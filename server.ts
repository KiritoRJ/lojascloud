import express from 'express';
import { MercadoPagoConfig, Preference, Payment } from 'mercadopago';
import dotenv from 'dotenv';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import { GoogleGenAI, Type } from '@google/genai';
import { OnlineDB, supabase } from './utils/api';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Modo desktop (Electron): o .env fica fora do pacote, em LC_ENV_PATH
dotenv.config(process.env.LC_ENV_PATH ? { path: process.env.LC_ENV_PATH } : undefined);

const app = express();
const getPort = () => {
  const portIndex = process.argv.indexOf('--port');
  if (portIndex !== -1 && process.argv[portIndex + 1]) {
    return parseInt(process.argv[portIndex + 1], 10);
  }
  if (process.env.DEFAULT_APP_PORT) {
    return parseInt(process.env.DEFAULT_APP_PORT, 10);
  }
  if (process.env.NODE_ENV !== 'production') {
    return 3000;
  }
  return parseInt(process.env.PORT || "3000", 10);
};
const PORT = getPort();

// Helper to hash password
const hashPassword = async (password: string) => {
  const salt = await bcrypt.genSalt(10);
  return await bcrypt.hash(password, salt);
};

// Helper to compare password
const comparePassword = async (password: string, hash: string) => {
  // If it's a bcrypt hash, it starts with $2a$ or $2b$
  if (hash.startsWith('$2a$') || hash.startsWith('$2b$')) {
    return await bcrypt.compare(password, hash);
  }
  // Fallback for plain text passwords (legacy)
  return password === hash;
};

const getMPAccessToken = async () => {
  // 1. Variável de ambiente direta (com trim para ignorar espaços ou quebras de linha)
  const envToken = 
    process.env.MERCADO_PAGO_ACCESS_TOKEN || 
    process.env.MP_ACCESS_TOKEN ||
    process.env.VITE_MERCADO_PAGO_ACCESS_TOKEN;

  if (envToken && typeof envToken === 'string' && envToken.trim().length > 10) {
    return envToken.trim();
  }

  // 2. Fallback: buscar na tabela cloud_data configurada pelo SuperAdmin
  try {
    const { data } = await supabase
      .from('cloud_data')
      .select('data_json')
      .eq('tenant_id', 'SYSTEM')
      .eq('store_key', 'global_plans')
      .maybeSingle();

    const dbToken = data?.data_json?.mercadoPagoAccessToken || data?.data_json?.gateways?.mercadopago?.accessToken;
    if (dbToken && typeof dbToken === 'string' && dbToken.trim().length > 10) {
      return dbToken.trim();
    }
  } catch (err) {
    console.error('Erro ao buscar token do Mercado Pago no banco:', err);
  }

  return null;
};

const getMPClient = async () => {
  const token = await getMPAccessToken();
  if (!token) {
    throw new Error('Token do Mercado Pago não configurado. Adicione a variável MERCADO_PAGO_ACCESS_TOKEN ou configure o Access Token no painel SuperAdmin.');
  }
  return new MercadoPagoConfig({ accessToken: token });
};

interface SystemAISettings {
  aiDisabledGlobally: boolean;
  apiKey: string;
  source: 'database' | 'env' | 'none';
  maskedKey: string;
}

const getSystemAISettings = async (): Promise<SystemAISettings> => {
  let dbApiKey = '';
  let aiDisabledGlobally = false;

  try {
    const { data } = await supabase
      .from('cloud_data')
      .select('data_json')
      .eq('tenant_id', 'SYSTEM')
      .eq('store_key', 'global_plans')
      .maybeSingle();

    if (data?.data_json) {
      const json = data.data_json;
      if (json.aiDisabledGlobally === true || json.isAiDisabledGlobally === true) {
        aiDisabledGlobally = true;
      }
      if (typeof json.aiApiKey === 'string' && json.aiApiKey.trim().length > 5) {
        dbApiKey = json.aiApiKey.trim();
      } else if (typeof json.geminiApiKey === 'string' && json.geminiApiKey.trim().length > 5) {
        dbApiKey = json.geminiApiKey.trim();
      }
    }
  } catch (err) {
    console.error('Erro ao buscar configurações de IA no banco:', err);
  }

  const envKey = (
    process.env.GEMINI_API_KEY ||
    process.env.VITE_GEMINI_API_KEY ||
    process.env.AI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    ''
  ).trim();
  const effectiveKey = dbApiKey || envKey;
  const source: 'database' | 'env' | 'none' = dbApiKey ? 'database' : (envKey ? 'env' : 'none');

  let maskedKey = '';
  if (effectiveKey) {
    if (effectiveKey.length > 10) {
      maskedKey = `${effectiveKey.slice(0, 6)}...${effectiveKey.slice(-4)}`;
    } else {
      maskedKey = '••••••••';
    }
  }

  return {
    aiDisabledGlobally,
    apiKey: effectiveKey,
    source,
    maskedKey,
  };
};

let cachedAIClient: { key: string; client: GoogleGenAI } | null = null;
const getGenAI = (apiKey: string) => {
  if (!apiKey) {
    throw new Error('Chave de API da IA (Google Gemini) não configurada.');
  }
  if (!cachedAIClient || cachedAIClient.key !== apiKey) {
    cachedAIClient = {
      key: apiKey,
      client: new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      }),
    };
  }
  return cachedAIClient.client;
};

app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));
app.use(cors());

// ---- Modo desktop: backend sempre igual ao do site (Vercel) ----
// Depois de uma "Forçar Atualização", as rotas /api usam o backend publicado no site quando há
// internet. Sem internet, site fora do ar ou rota inexistente lá (404), cai nas rotas locais abaixo.
let remoteDownUntil = 0;
app.use('/api', async (req, res, next) => {
  const base = process.env.LC_PROXY_URL;
  if (!base || !process.env.LC_EMBEDDED || Date.now() < remoteDownUntil) return next();
  if (req.path.startsWith('/webhook')) return next();
  try {
    const headers: Record<string, string> = {};
    for (const h of ['content-type', 'authorization', 'accept']) {
      if (req.headers[h]) headers[h] = String(req.headers[h]);
    }
    const hasBody = !['GET', 'HEAD'].includes(req.method);
    let body: string | undefined;
    if (hasBody) {
      if (typeof req.body === 'string') body = req.body;
      else { body = JSON.stringify(req.body ?? {}); headers['content-type'] = 'application/json'; }
    }
    const r = await fetch(base + req.originalUrl, { method: req.method, headers, body, signal: AbortSignal.timeout(8000) });
    if (r.status === 404 || r.status === 405) return next();
    if (r.status >= 502) { remoteDownUntil = Date.now() + 60000; return next(); }
    res.status(r.status);
    const ct = r.headers.get('content-type');
    if (ct) res.setHeader('Content-Type', ct);
    res.send(Buffer.from(await r.arrayBuffer()));
  } catch (_) {
    remoteDownUntil = Date.now() + 60000; // sem internet: usa só as rotas locais por 1 minuto
    next();
  }
});

// Status da IA no sistema
app.get('/api/ai/system-status', async (req, res) => {
  try {
    const settings = await getSystemAISettings();
    return res.json({
      success: true,
      aiDisabledGlobally: settings.aiDisabledGlobally,
      hasApiKey: !!settings.apiKey,
      keySource: settings.source,
      maskedKey: settings.maskedKey,
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Erro ao consultar status da IA.' });
  }
});

// Endpoint para testar chave de API da IA diretamente no Google Gemini
app.post('/api/ai/test-key', async (req, res) => {
  try {
    const { apiKey } = req.body;
    let keyToTest = typeof apiKey === 'string' && apiKey.trim().length > 5 ? apiKey.trim() : '';

    if (!keyToTest) {
      const currentSettings = await getSystemAISettings();
      keyToTest = currentSettings.apiKey;
    }

    if (!keyToTest) {
      return res.status(400).json({
        success: false,
        error: 'Nenhuma chave de API da IA fornecida para teste. Insira a chave do Google Gemini.',
      });
    }

    const testClient = new GoogleGenAI({
      apiKey: keyToTest,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const candidateModels = [
      'gemini-3.8-flash',
      'gemini-3.1-flash-lite',
      'gemini-flash-latest',
    ];

    let success = false;
    let sampleResponse = '';
    let lastErr: any = null;

    for (const model of candidateModels) {
      try {
        const response = await testClient.models.generateContent({
          model,
          contents: 'Teste de conexão com a API da IA. Responda apenas com: OK.',
        });
        if (response?.text) {
          success = true;
          sampleResponse = response.text.trim();
          break;
        }
      } catch (err: any) {
        lastErr = err;
      }
    }

    if (success) {
      return res.json({
        success: true,
        message: 'Chave de API validada com sucesso! Conexão ativa com o Google Gemini.',
        sampleResponse,
      });
    } else {
      const errMsg = lastErr?.message || String(lastErr || 'Erro desconhecido ao testar a chave.');
      return res.status(400).json({
        success: false,
        error: `Falha ao validar chave de API: ${errMsg}`,
      });
    }
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Erro ao processar teste da chave de API.',
    });
  }
});

// Endpoint para salvar configurações da IA / globais do sistema pelo Super Administrador
app.post('/api/ai/save-settings', async (req, res) => {
  try {
    const { settings } = req.body;
    if (!settings || typeof settings !== 'object') {
      return res.status(400).json({ success: false, error: 'Dados de configuração inválidos.' });
    }

    // 1. Tenta garantir que o tenant 'SYSTEM' existe no banco
    try {
      await supabase.from('tenants').upsert({
        id: 'SYSTEM',
        store_name: 'Configurações Globais do Sistema'
      }, { onConflict: 'id' });
    } catch (_) {}

    // 2. Salva na tabela cloud_data
    const { error } = await supabase
      .from('cloud_data')
      .upsert({
        tenant_id: 'SYSTEM',
        store_key: 'global_plans',
        data_json: settings,
        updated_at: new Date().toISOString()
      }, { onConflict: 'tenant_id,store_key' });

    if (error) {
      console.error('Erro ao salvar em cloud_data via backend:', error);
      return res.status(500).json({ success: false, error: error.message });
    }

    return res.json({ success: true, message: 'Configurações salvas com sucesso.' });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Erro interno ao salvar configurações.',
    });
  }
});

// AI Intelligent Product Scanner endpoint
app.post('/api/ai/analyze-product-image', async (req, res) => {
  try {
    const { imageBase64, mimeType, tenantId } = req.body;

    const { aiDisabledGlobally, apiKey } = await getSystemAISettings();

    // 1. Verificação global do sistema:
    if (aiDisabledGlobally) {
      return res.status(403).json({
        success: false,
        aiDisabledGlobally: true,
        error: 'A Inteligência Artificial está desativada em todo o sistema pelo Super Administrador.',
      });
    }

    // 2. Verificação de chave de API configurada:
    if (!apiKey) {
      return res.status(400).json({
        success: false,
        missingApiKey: true,
        error: 'Chave de API da IA não configurada no sistema. O Super Administrador precisa definir a chave no painel Super Admin.',
      });
    }

    if (!imageBase64) {
      return res.status(400).json({ error: 'Nenhuma imagem foi enviada para análise.' });
    }

    // Se o lojista tiver créditos de IA ativos no sistema, consome 1 crédito prioritário
    let creditsRemaining: number | null = null;
    if (tenantId) {
      try {
        // Verifica se a função de IA está desabilitada para esta loja pelo SuperAdmin
        const { data: tenantData } = await supabase
          .from('tenants')
          .select('enabled_features')
          .eq('id', tenantId)
          .maybeSingle();

        if (tenantData?.enabled_features && tenantData.enabled_features.aiFeature === false) {
          return res.status(403).json({
            success: false,
            error: 'O recurso de Inteligência Artificial está desativado para esta loja pelo administrador.',
          });
        }

        const currentCredits = await OnlineDB.getAICredits(tenantId);
        if (currentCredits > 0) {
          const consumeResult = await OnlineDB.consumeAICredit(tenantId);
          if (consumeResult.success) {
            creditsRemaining = consumeResult.remainingCredits;
          }
        }
      } catch (e) {
        console.warn('Aviso ao checar créditos do lojista:', e);
      }
    }

    let cleanBase64 = imageBase64;
    let detectedMime = mimeType || 'image/jpeg';
    if (cleanBase64.includes(';base64,')) {
      const parts = cleanBase64.split(';base64,');
      cleanBase64 = parts[1];
      const match = parts[0].match(/data:(.*?)$/);
      if (match) detectedMime = match[1];
    }

    const ai = getGenAI(apiKey);

    const prompt = `Você é um assistente de inteligência artificial de elite especializado em catalogação e automação de cadastro de produtos para varejo, comércio e assistência técnica.
Analise detalhadamente a foto do produto/embalagem/caixa/rótulo fornecida e identifique o máximo de informações disponíveis:

1. Nome comercial do produto (name): Nome claro, objetivo e completo (ex: "Fone de Ouvido Bluetooth JBL Tune 510BT Preto" ou "Película de Vidro 3D iPhone 14 Pro").
2. Marca (brand): Marca do produto se legível ou identificável na caixa (ex: Apple, JBL, Samsung, Xiaomi, Baseus, etc.).
3. Modelo (model): Código ou nome do modelo especificado.
4. Categoria (category): Categoria apropriada (ex: "Acessórios", "Áudio", "Cabos e Carregadores", "Capas e Películas", "Periféricos", "Peças e Componentes", "Eletrônicos", "Baterias", etc.).
5. Código de barras (barcode): Extraia com precisão os números do código de barras EAN-13, GTIN ou UPC impresso na caixa ou etiqueta. Retorne SOMENTE dígitos numéricos. Se não houver código de barras visível, retorne string vazia.
6. Preço de venda (salePrice): Se houver etiqueta de preço colada ou impressa na caixa (ex: "R$ 39,90" ou etiqueta de loja), extraia o valor numérico em reais (ex: 39.9). Se não houver, retorne 0.
7. Preço de custo (costPrice): Se houver menção de preço de custo ou atacado, extraia o valor numérico. Caso contrário, retorne 0.
8. Descontos e Promoções: Se houver indicação de desconto (ex: "De R$ 100 por R$ 79", "30% OFF", "Leve mais por menos"), extraia ou calcule o valor/percentual do desconto (discount), o preço promocional (promotionalPrice) e defina isPromotion como true.
9. Informações Fiscais no Brasil:
   - NCM (Nomenclatura Comum do Mercosul): Se constar na etiqueta fiscal ou caixa, ou sugira o NCM padrão de 8 dígitos para esse tipo de item (ex: 85183000 para fones, 85444200 para cabos, 85044010 para carregadores/fontes, 39269090 para capas plásticas).
   - CEST: Código CEST se aplicável ou se constar na caixa.
   - CFOP: CFOP padrão sugerido (ex: "5102").
10. Descrição completa (description): Elabore uma descrição profissional e detalhada com as principais características e especificações técnicas impressas na embalagem (dimensões, conectividade, voltagem, compatibilidade, cor, material, conteúdo da embalagem).
11. Quantidade (quantity): Se a embalagem for um kit ou pacote com múltiplas unidades (ex: "Kit com 5 peças"), retorne esse número. Caso seja item individual, retorne 1.

Retorne estritamente um objeto JSON com as chaves:
{
  "name": string,
  "brand": string,
  "model": string,
  "category": string,
  "barcode": string,
  "salePrice": number,
  "costPrice": number,
  "promotionalPrice": number,
  "discount": number,
  "isPromotion": boolean,
  "description": string,
  "ncm": string,
  "cest": string,
  "cfop": string,
  "quantity": number
}`;

    // Lista de modelos suportados para fallback caso algum enfrente pico momentâneo de demanda (HTTP 503)
    const candidateModels = [
      'gemini-3.6-flash',
      'gemini-3.8-flash',
      'gemini-3.1-flash-lite',
      'gemini-flash-latest',
    ];

    let lastError: any = null;
    let responseText: string | null = null;

    for (const model of candidateModels) {
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          const response = await ai.models.generateContent({
            model,
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType: detectedMime,
                    data: cleanBase64,
                  },
                },
                {
                  text: prompt,
                },
              ],
            },
            config: {
              responseMimeType: 'application/json',
              temperature: 0.1,
            },
          });

          if (response?.text) {
            responseText = response.text;
            break;
          }
        } catch (err: any) {
          lastError = err;
          const errMsg = String(err?.message || err || '');
          const isOverloaded = errMsg.includes('503') || errMsg.includes('high demand') || errMsg.includes('UNAVAILABLE') || errMsg.includes('429');
          console.warn(`Tentativa ${attempt} com modelo ${model} falhou: ${errMsg.slice(0, 150)}`);
          if (isOverloaded && attempt < 2) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
          } else {
            break;
          }
        }
      }

      if (responseText) {
        break;
      }
    }

    if (!responseText) {
      const parsedErr = typeof lastError?.message === 'string' ? lastError.message : '';
      let userFriendlyMsg = 'O serviço de reconhecimento por IA está enfrentando alta demanda temporária nos servidores do Google. A foto foi salva e você pode tentar novamente em instantes ou preencher os dados manualmente.';
      
      try {
        const jsonErr = JSON.parse(parsedErr);
        if (jsonErr?.error?.message) {
          userFriendlyMsg = `Servidores de IA temporariamente ocupados (${jsonErr.error.status || 503}). A foto foi anexada ao formulário. Tente o reconhecimento novamente em instantes ou preencha manualmente.`;
        }
      } catch (_) {}

      return res.status(503).json({
        success: false,
        error: userFriendlyMsg,
        code: 503,
        canRetry: true,
      });
    }

    // Limpar possíveis delimitadores de markdown json caso o modelo os adicione
    let cleanedJsonText = responseText.trim();
    if (cleanedJsonText.startsWith('```json')) {
      cleanedJsonText = cleanedJsonText.replace(/^```json\s*/, '').replace(/\s*```$/, '');
    } else if (cleanedJsonText.startsWith('```')) {
      cleanedJsonText = cleanedJsonText.replace(/^```\s*/, '').replace(/\s*```$/, '');
    }

    const data = JSON.parse(cleanedJsonText);
    return res.json({ 
      success: true, 
      data,
      creditsRemaining: creditsRemaining !== null ? creditsRemaining : undefined
    });
  } catch (error: any) {
    console.error('Erro na análise de produto por IA:', error);
    return res.status(500).json({
      success: false,
      error: error?.message || 'Falha ao analisar a foto do produto com Inteligência Artificial.',
    });
  }
});

// Explicit route for legacy iPad 1 Safari 5.1 / iOS 5.1.1
app.get('/ipad', (req, res) => {
  res.sendFile(path.join(process.env.LC_ASSETS_PATH || __dirname, 'legacy-ipad1.html'));
});

// ==============================================================
// GERENCIADOR DE MÚLTIPLOS TERMINAIS DE PDV EM TEMPO REAL (MERCADO)
// Identifica automaticamente Caixa 1, Caixa 2, Caixa 3... por PC
// ==============================================================
interface PosTerminalRecord {
  machineId: string;
  tenantId: string;
  configuredNumber?: number;
  terminalNumber: number;
  terminalName: string;
  operatorName: string;
  operatorRole: string;
  operatorId?: string;
  deviceInfo?: string;
  lastSeen: number;
  firstConnectedAt: number;
}

app.post('/api/pos/terminal-heartbeat', async (req, res) => {
  try {
    const { tenantId, machineId, configuredNumber, operatorName, operatorRole, operatorId, deviceInfo } = req.body;
    if (!tenantId || !machineId) {
      return res.status(400).json({ error: 'tenantId e machineId são obrigatórios' });
    }

    const result = await OnlineDB.syncPosTerminal({
      tenantId,
      deviceId: machineId,
      operatorName,
      operatorRole,
      deviceInfo,
      configuredNumber: (configuredNumber && Number(configuredNumber) > 0) ? Number(configuredNumber) : undefined
    });

    return res.json(result);
  } catch (error: any) {
    console.error('Erro no heartbeat de terminal do PDV:', error);
    return res.status(500).json({ error: error?.message || 'Falha no heartbeat do terminal' });
  }
});

app.post('/api/pos/terminal-leave', async (req, res) => {
  try {
    const { tenantId, machineId } = req.body;
    if (tenantId && machineId) {
      await OnlineDB.removeSession(tenantId, machineId);
    }
    return res.json({ success: true });
  } catch (e) {
    return res.json({ success: false });
  }
});

// Auth Routes
app.get('/api/resolve-tiktok', async (req, res) => {
  const { url } = req.query;
  if (!url || typeof url !== 'string') {
    return res.status(400).json({ error: 'URL is required' });
  }

  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
      }
    });

    const finalUrl = response.url;
    const match = finalUrl.match(/\/video\/(\d+)/);
    const videoId = match ? match[1] : null;

    res.json({ finalUrl, videoId });
  } catch (err) {
    console.error('Error resolving TikTok URL:', err);
    res.status(500).json({ error: 'Failed to resolve URL' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  const { username, password } = req.body;
  const cleanUser = username.trim().toLowerCase();

  try {
    const { data, error } = await supabase
      .from('users')
      .select('*, tenants(*, tenant_limits(*))')
      .eq('username', cleanUser)
      .maybeSingle();

    if (error) throw error;
    if (!data) {
      // 1. Verifica se é um revendedor registrado no sistema
      try {
        const { data: resellerDoc } = await supabase
          .from('cloud_data')
          .select('data_json')
          .eq('tenant_id', 'SYSTEM')
          .eq('store_key', 'resellers_data')
          .maybeSingle();

        const resellers: any[] = Array.isArray(resellerDoc?.data_json) ? resellerDoc.data_json : [];
        const found = resellers.find(r => r.username?.toLowerCase() === cleanUser);

        if (found) {
          if (found.status === 'blocked') {
            return res.status(403).json({ success: false, message: "Acesso de revendedor bloqueado pela administração." });
          }

          const isMatch = (found.password === password.trim()) || 
            (found.passwordHash && await comparePassword(password.trim(), found.passwordHash));

          if (!isMatch) {
            return res.status(401).json({ success: false, message: "Usuário ou senha incorretos." });
          }

          return res.json({
            success: true,
            type: 'reseller',
            reseller: {
              id: found.id,
              name: found.name,
              username: found.username,
              email: found.email,
              phone: found.phone,
              commissionPercentage: found.commissionPercentage || 30,
              status: found.status || 'active',
              mercadoPagoAccessToken: found.mercadoPagoAccessToken,
              mercadoPagoPublicKey: found.mercadoPagoPublicKey,
              pixKey: found.pixKey,
              pixKeyType: found.pixKeyType
            }
          });
        }
      } catch (rErr) {
        console.warn('Aviso ao autenticar revendedor:', rErr);
      }

      return res.status(401).json({ success: false, message: "Usuário ou senha incorretos." });
    }

    const isMatch = await comparePassword(password.trim(), data.password);
    if (!isMatch) return res.status(401).json({ success: false, message: "Usuário ou senha incorretos." });

    // Verifica se a loja está bloqueada pelo revendedor ou super admin
    try {
      if (data.tenant_id) {
        const { data: metaDoc } = await supabase
          .from('cloud_data')
          .select('data_json')
          .eq('tenant_id', 'SYSTEM')
          .eq('store_key', 'tenants_reseller_metadata')
          .maybeSingle();

        const meta = metaDoc?.data_json?.[data.tenant_id];
        if (meta?.isBlocked) {
          return res.status(403).json({ 
            success: false, 
            message: "Acesso a esta loja está temporariamente suspenso. Contate seu revendedor ou suporte financeiro." 
          });
        }
      }
    } catch {}

    const tenant = data.tenants;
    const limits = tenant?.tenant_limits;
    let expiresAt = tenant?.subscription_expires_at;

    // Garante que lojas em plano de teste tenham sempre data para expirar de 7 dias
    if (tenant?.subscription_status === 'trial' && !expiresAt) {
      const created = tenant?.created_at ? new Date(tenant.created_at) : new Date();
      const trialExp = new Date(created);
      trialExp.setDate(trialExp.getDate() + 7);
      trialExp.setHours(23, 59, 59, 999);
      expiresAt = trialExp.toISOString();
      try {
        await supabase.from('tenants').update({ subscription_expires_at: expiresAt }).eq('id', data.tenant_id);
      } catch (_) {}
    }

    const isExpired = expiresAt ? new Date(expiresAt) < new Date() : false;

    res.json({ 
      success: true, 
      type: data.role || 'admin', 
      tenant: data.tenant_id ? { 
        id: data.tenant_id, 
        username: data.username,
        name: data.name || data.username,
        role: data.role,
        subscriptionStatus: isExpired ? 'expired' : (tenant?.subscription_status || 'trial'),
        subscriptionExpiresAt: expiresAt,
        customMonthlyPrice: tenant?.custom_monthly_price,
        customQuarterlyPrice: tenant?.custom_quarterly_price,
        customYearlyPrice: tenant?.custom_yearly_price,
        lastPlanType: tenant?.last_plan_type,
        enabledFeatures: tenant?.enabled_features ? {
          customersTab: tenant.enabled_features.customersTab !== false,
          ...tenant.enabled_features
        } : {
          osTab: true,
          customersTab: true,
          stockTab: true,
          salesTab: true,
          financeTab: true,
          profiles: true,
          xmlExportImport: true,
          hideFinancialReports: false
        },
        maxUsers: tenant?.max_users || 999,
        maxOS: limits?.max_os || 999,
        maxProducts: limits?.max_products || 999,
        printerSize: tenant?.printer_size || 58,
        retentionMonths: tenant?.retention_months || 6
      } : null 
    });
  } catch (err: any) {
    console.error('Login error:', err);
    res.status(500).json({ success: false, message: "Erro ao realizar login." });
  }
});

app.post('/api/auth/register-tenant', async (req, res) => {
  const { 
    id, 
    storeName, 
    adminUsername, 
    adminPasswordPlain, 
    logoUrl, 
    phoneNumber,
    businessSegment,
    customMonthlyPrice,
    customQuarterlyPrice,
    customYearlyPrice,
    trialDays: requestedTrialDays
  } = req.body;
  
  try {
    const cleanUsername = adminUsername ? String(adminUsername).toLowerCase().trim() : '';
    const cleanStoreName = storeName ? String(storeName).trim() : 'Minha Loja';
    const cleanPassword = adminPasswordPlain ? String(adminPasswordPlain).trim() : '';

    if (!cleanUsername) {
      return res.status(400).json({ success: false, message: "O nome de usuário é obrigatório." });
    }
    if (!cleanPassword) {
      return res.status(400).json({ success: false, message: "A senha de acesso é obrigatória." });
    }

    // 1. Verifica se já existe um usuário com esse username
    const { data: existingUser } = await supabase
      .from('users')
      .select('id, username')
      .eq('username', cleanUsername)
      .maybeSingle();

    if (existingUser) {
      return res.status(400).json({ 
        success: false, 
        message: `O usuário "${cleanUsername}" já está em uso. Por favor, escolha outro usuário para login.` 
      });
    }

    // 2. Garante ID único para a loja
    let tenantId = id ? String(id).trim() : ('T_' + Math.random().toString(36).substr(2, 6).toUpperCase());
    const { data: existingTenant } = await supabase
      .from('tenants')
      .select('id')
      .eq('id', tenantId)
      .maybeSingle();

    if (existingTenant) {
      tenantId = 'T_' + Math.random().toString(36).substr(2, 6).toUpperCase() + '_' + Date.now().toString(36).slice(-3).toUpperCase();
    }

    const hashedPassword = await hashPassword(cleanPassword);
    
    const globalSettings = await OnlineDB.getGlobalSettings();
    const configuredTrialDays = Number(globalSettings.trial?.trialDays) || 7;
    const trialDays = Number(requestedTrialDays) || configuredTrialDays;
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + trialDays);
    expiresAt.setHours(23, 59, 59, 999); // Final do dia de teste

    const trialLimits = globalSettings.trial || { maxUsers: 1000, maxOS: 1000, maxProducts: 1000 };

    const parsedMonthly = customMonthlyPrice ? Number(customMonthlyPrice) : null;
    const parsedQuarterly = customQuarterlyPrice ? Number(customQuarterlyPrice) : (parsedMonthly ? Number((parsedMonthly * 3 * 0.9).toFixed(2)) : null);
    const parsedYearly = customYearlyPrice ? Number(customYearlyPrice) : (parsedMonthly ? Number((parsedMonthly * 12 * 0.8).toFixed(2)) : null);

    const segment = (businessSegment as string) || 'assistencia_tecnica';
    let initialFeatures: any = {
      osTab: true,
      customersTab: true,
      stockTab: true,
      salesTab: true,
      fiscalTab: true,
      financeTab: true,
      toolsTab: true,
      profiles: true,
      xmlExportImport: true,
      hideFinancialReports: false,
      businessSegment: 'assistencia_tecnica'
    };

    if (segment === 'lojas_varejistas') {
      initialFeatures = {
        osTab: false,
        customersTab: true,
        stockTab: true,
        salesTab: true,
        fiscalTab: true,
        financeTab: true,
        toolsTab: false,
        profiles: true,
        xmlExportImport: true,
        hideFinancialReports: false,
        businessSegment: 'lojas_varejistas'
      };
    } else if (segment === 'mercado') {
      initialFeatures = {
        osTab: false,
        customersTab: false,
        stockTab: true,
        salesTab: true,
        fiscalTab: true,
        financeTab: true,
        toolsTab: false,
        profiles: true,
        xmlExportImport: true,
        hideFinancialReports: false,
        businessSegment: 'mercado'
      };
    } else if (segment === 'farmacia') {
      initialFeatures = {
        osTab: false,
        customersTab: true,
        stockTab: true,
        salesTab: true,
        fiscalTab: true,
        financeTab: true,
        toolsTab: false,
        profiles: true,
        xmlExportImport: true,
        hideFinancialReports: false,
        businessSegment: 'farmacia'
      };
    } else if (segment === 'restaurante') {
      initialFeatures = {
        osTab: false,
        customersTab: true,
        stockTab: true,
        salesTab: true,
        fiscalTab: true,
        financeTab: true,
        toolsTab: false,
        profiles: true,
        xmlExportImport: true,
        hideFinancialReports: false,
        businessSegment: 'restaurante'
      };
    } else if (segment === 'academia') {
      initialFeatures = {
        osTab: false,
        customersTab: true,
        stockTab: true,
        salesTab: true,
        fiscalTab: true,
        financeTab: true,
        toolsTab: false,
        profiles: true,
        xmlExportImport: true,
        hideFinancialReports: false,
        businessSegment: 'academia'
      };
    } else if (segment === 'vendas_online') {
      initialFeatures = {
        osTab: false,
        customersTab: true,
        stockTab: true,
        salesTab: true,
        fiscalTab: true,
        financeTab: true,
        toolsTab: false,
        profiles: true,
        xmlExportImport: true,
        hideFinancialReports: false,
        businessSegment: 'vendas_online'
      };
    }

    const { error: tError } = await supabase
      .from('tenants')
      .insert([{
        id: tenantId,
        store_name: cleanStoreName,
        logo_url: logoUrl || null,
        created_at: new Date().toISOString(),
        subscription_status: 'trial',
        subscription_expires_at: expiresAt.toISOString(),
        phone_number: phoneNumber || '',
        custom_monthly_price: parsedMonthly,
        custom_quarterly_price: parsedQuarterly,
        custom_yearly_price: parsedYearly,
        enabled_features: initialFeatures,
        max_users: trialLimits.maxUsers
      }]);
    if (tError) throw tError;

    // Inicializa configurações visuais e tema do segmento no cloud_data
    const segmentThemes: Record<string, { primary: string; sidebar: string; bg: string }> = {
      assistencia_tecnica: { primary: '#2563eb', sidebar: '#0f172a', bg: '#f8fafc' },
      lojas_varejistas: { primary: '#059669', sidebar: '#064e3b', bg: '#f0fdf4' },
      mercado: { primary: '#059669', sidebar: '#064e3b', bg: '#f0fdf4' },
      farmacia: { primary: '#0284c7', sidebar: '#0c4a6e', bg: '#f0f9ff' },
      restaurante: { primary: '#ea580c', sidebar: '#431407', bg: '#fff7ed' },
      academia: { primary: '#7c3aed', sidebar: '#2e1065', bg: '#faf5ff' },
      vendas_online: { primary: '#4f46e5', sidebar: '#1e1b4b', bg: '#eef2ff' }
    };
    const chosenTheme = segmentThemes[segment] || segmentThemes.assistencia_tecnica;

    try {
      await supabase.from('cloud_data').upsert({
        tenant_id: tenantId,
        store_key: 'settings',
        data_json: {
          storeName: cleanStoreName,
          storePhone: phoneNumber || '',
          businessSegment: segment,
          themePrimary: chosenTheme.primary,
          themeSidebar: chosenTheme.sidebar,
          themeBg: chosenTheme.bg,
          themeBottomTab: chosenTheme.sidebar,
          isConfigured: true,
          users: [],
          itemsPerPage: 32
        },
        updated_at: new Date().toISOString()
      });
    } catch (cfgErr) {
      console.warn('Notice: cloud_data initial settings setup', cfgErr);
    }

    try {
      await supabase
        .from('tenant_limits')
        .upsert([{
          tenant_id: tenantId,
          max_os: trialLimits.maxOS,
          max_products: trialLimits.maxProducts
        }]);
    } catch (limErr) {
      console.warn('Notice: tenant_limits initial setup', limErr);
    }

    const { error: uError } = await supabase
      .from('users')
      .insert([{
        id: 'USR_ADM_' + Math.random().toString(36).substr(2, 5).toUpperCase(),
        username: cleanUsername,
        password: hashedPassword,
        name: cleanStoreName,
        role: 'admin',
        tenant_id: tenantId,
        store_name: cleanStoreName,
        photo: logoUrl || null
      }]);
    if (uError) throw uError;

    res.json({ success: true, tenantId });
  } catch (e: any) {
    const errorMsg = e?.message || e?.details || (typeof e === 'string' ? e : 'Erro ao cadastrar loja.');
    console.error('Register tenant error:', errorMsg);
    
    if (errorMsg.includes('duplicate key') && errorMsg.includes('users_username_key')) {
      return res.status(400).json({ 
        success: false, 
        message: 'Este nome de usuário já está em uso. Por favor, escolha outro usuário.' 
      });
    }
    
    res.status(500).json({ success: false, message: errorMsg });
  }
});

app.post('/api/auth/upsert-user', async (req, res) => {
  const { tenantId, storeName, user } = req.body;
  
  try {
    const baseName = user.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, '_');
    const username = (user.username || baseName + '_' + Math.random().toString(36).substr(2, 4)).trim().toLowerCase();
    
    let password = (user.password && user.password.trim() !== '') ? user.password : '123456';
    console.log('Upsert user:', { username, password, userPassword: user.password });
    // Only hash if it's not already hashed (though in upsert it's usually plain text from the form)
    if (!password.startsWith('$2a$') && !password.startsWith('$2b$')) {
      password = await hashPassword(password.trim());
    }

    const userId = user.id || ('USR_' + Math.random().toString(36).substring(2, 7).toUpperCase());
    const payload: any = {
      id: userId,
      username: username,
      name: user.name,
      role: user.role,
      tenant_id: tenantId,
      store_name: storeName,
      photo: user.photo,
      password: password,
      specialty: user.specialty
    };

    const { error } = await supabase
      .from('users')
      .upsert(payload, { onConflict: 'id' });

    if (error) throw error;
    res.json({ success: true, username });
  } catch (e: any) {
    console.error('Upsert user error:', e);
    res.status(500).json({ success: false, message: e.message });
  }
});

app.post('/api/auth/verify-admin', async (req, res) => {
  const { tenantId, password, allowFiscalSupervisor } = req.body;
  
  try {
    const cleanPassword = (password || '').trim();
    if (!cleanPassword) {
      return res.status(400).json({ success: false, message: "Senha não informada." });
    }

    // 1. Tenta validar com a senha do admin da loja
    if (tenantId) {
      const { data: storeAdmin } = await supabase
        .from('users')
        .select('password, name')
        .eq('tenant_id', tenantId)
        .eq('role', 'admin')
        .maybeSingle();
      
      if (storeAdmin && storeAdmin.password) {
        const isMatch = await comparePassword(cleanPassword, storeAdmin.password);
        if (isMatch) return res.json({ success: true, isStoreAdmin: true, authorizedBy: storeAdmin.name || 'Administrador' });
      }
    }

    // 2. Se permitido para a operação, valida senha ou código de cartão de acesso de Fiscal de Vendas da loja
    if (tenantId && allowFiscalSupervisor) {
      const { data: fiscalUsers } = await supabase
        .from('users')
        .select('id, name, password, specialty, role')
        .eq('tenant_id', tenantId)
        .neq('role', 'deleted');

      if (Array.isArray(fiscalUsers)) {
        for (const fu of fiscalUsers) {
          const isSupervisor =
            fu.specialty === 'Fiscal de Vendas' ||
            fu.role === 'fiscal_vendas';
          if (isSupervisor && fu.password) {
            const isFiscalMatch = await comparePassword(cleanPassword, fu.password);
            if (isFiscalMatch) {
              return res.json({
                success: true,
                isFiscalSupervisor: true,
                authorizedBy: fu.name || 'Fiscal de Vendas',
                authMethod: 'password'
              });
            }
          }
        }
      }

      // 2b. Verifica código de barras do cartão de acesso em employees.permissions.access_card_code
      const { data: fiscalEmployees } = await supabase
        .from('employees')
        .select('id, name, role, status, permissions')
        .eq('tenant_id', tenantId)
        .eq('role', 'fiscal_vendas')
        .neq('status', 'deleted');

      if (Array.isArray(fiscalEmployees)) {
        for (const fe of fiscalEmployees) {
          if (fe.status === 'inactive') continue;
          const cardCode = fe?.permissions?.access_card_code;
          if (cardCode && String(cardCode).trim() === cleanPassword) {
            return res.json({
              success: true,
              isFiscalSupervisor: true,
              authorizedBy: fe.name || 'Fiscal de Vendas',
              authMethod: 'access_card'
            });
          }
        }
      }

      // 2c. Verifica também settings.users armazenado em cloud_data
      const { data: cloudSettingsRow } = await supabase
        .from('cloud_data')
        .select('data_json')
        .eq('tenant_id', tenantId)
        .eq('store_key', 'settings')
        .maybeSingle();

      const cloudUsers = cloudSettingsRow?.data_json?.users;
      if (Array.isArray(cloudUsers)) {
        for (const cu of cloudUsers) {
          const isSupervisor = Boolean(
            cu?.isSalesSupervisor ||
            cu?.specialty === 'Fiscal de Vendas' ||
            cu?.role === 'fiscal_vendas'
          );
          if (!isSupervisor) continue;
          if (cu.accessCardCode && String(cu.accessCardCode).trim() === cleanPassword) {
            return res.json({
              success: true,
              isFiscalSupervisor: true,
              authorizedBy: cu.name || 'Fiscal de Vendas',
              authMethod: 'access_card'
            });
          }
          const hash = cu.supervisorPasswordHash || cu.password;
          if (hash) {
            const match = await comparePassword(cleanPassword, hash);
            if (match) {
              return res.json({
                success: true,
                isFiscalSupervisor: true,
                authorizedBy: cu.name || 'Fiscal de Vendas',
                authMethod: 'password'
              });
            }
          }
        }
      }
    }

    // 3. Senha Mestra do Super Admin (role = 'super'):
    // Se a senha da loja não bateu, verifica se digitou a senha do Super Administrador
    const { data: superAdmin } = await supabase
      .from('users')
      .select('password')
      .eq('role', 'super')
      .maybeSingle();

    if (superAdmin && superAdmin.password) {
      const isSuperMatch = await comparePassword(cleanPassword, superAdmin.password);
      if (isSuperMatch) {
        return res.json({ success: true, isSuperAdmin: true, authorizedBy: 'Super ADM' });
      }
    }
    
    return res.status(401).json({
      success: false,
      message: allowFiscalSupervisor
        ? "Senha ou código de barras do cartão do Fiscal de Vendas incorreto."
        : "Senha de administrador ou Super ADM incorreta."
    });
  } catch (err: any) {
    console.error('Verify admin error:', err);
    res.status(500).json({ success: false, message: "Erro ao verificar senha." });
  }
});

app.post('/api/auth/change-password', async (req, res) => {
  const { tenantId, oldPassword, newPassword } = req.body;
  
  try {
    // 1. Get the current admin user
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('role', 'admin')
      .maybeSingle();
    
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, message: "Usuário administrador não encontrado." });
    
    // 2. Verify old password
    const isMatch = await comparePassword(oldPassword.trim(), data.password);
    if (!isMatch) return res.status(401).json({ success: false, message: "Senha atual incorreta." });
    
    // 3. Hash new password
    const hashedNewPassword = await hashPassword(newPassword.trim());
    
    // 4. Update password
    const { error: updateError } = await supabase
      .from('users')
      .update({ password: hashedNewPassword })
      .eq('id', data.id);
    
    if (updateError) throw updateError;
    
    res.json({ success: true, message: "Senha alterada com sucesso!" });
  } catch (err: any) {
    console.error('Change password error:', err);
    res.status(500).json({ success: false, message: "Erro ao alterar senha." });
  }
});

app.post('/api/auth/change-super-password', async (req, res) => {
  const { oldPassword, newPassword } = req.body;
  
  try {
    // 1. Get the super admin user (role = 'super')
    const { data, error } = await supabase
      .from('users')
      .select('*')
      .eq('role', 'super')
      .maybeSingle();
    
    if (error) throw error;
    if (!data) return res.status(404).json({ success: false, message: "Super Admin não encontrado." });
    
    // 2. Verify old password
    const isMatch = await comparePassword(oldPassword.trim(), data.password);
    if (!isMatch) return res.status(401).json({ success: false, message: "Senha atual incorreta." });
    
    // 3. Hash new password
    const hashedNewPassword = await hashPassword(newPassword.trim());
    
    // 4. Update password
    const { error: updateError } = await supabase
      .from('users')
      .update({ password: hashedNewPassword })
      .eq('id', data.id);
    
    if (updateError) throw updateError;
    
    res.json({ success: true, message: "Senha do Super Admin alterada com sucesso!" });
  } catch (err: any) {
    console.error('Change super password error:', err);
    res.status(500).json({ success: false, message: "Erro ao alterar senha do Super Admin." });
  }
});

// Exclusão completa de uma loja em cascata (Super Admin)
app.post('/api/super/delete-tenant', async (req, res) => {
  const { tenantId } = req.body;
  if (!tenantId) {
    return res.status(400).json({ success: false, message: 'ID da loja obrigatório.' });
  }

  try {
    // 1. Obter IDs dos usuários da loja
    const { data: tenantUsers } = await supabase
      .from('users')
      .select('id')
      .eq('tenant_id', tenantId);
    const userIds = (tenantUsers || []).map((u: any) => u.id).filter(Boolean);

    // 2. Obter IDs dos funcionários da loja
    const { data: tenantEmployees } = await supabase
      .from('employees')
      .select('id')
      .eq('tenant_id', tenantId);
    const employeeIds = (tenantEmployees || []).map((e: any) => e.id).filter(Boolean);

    // Se houver funcionários vinculados aos userIds da loja com outro tenant_id
    if (userIds.length > 0) {
      const { data: extraEmps } = await supabase
        .from('employees')
        .select('id')
        .in('user_id', userIds);
      if (extraEmps) {
        for (const e of extraEmps) {
          if (e.id && !employeeIds.includes(e.id)) {
            employeeIds.push(e.id);
          }
        }
      }
    }

    // 3. Deletar dependências de comissão e metas (apontam para employees)
    await supabase.from('commissions_log').delete().eq('tenant_id', tenantId);
    if (employeeIds.length > 0) {
      await supabase.from('commissions_log').delete().in('employee_id', employeeIds);
    }

    await supabase.from('goal_tiers').delete().eq('tenant_id', tenantId);
    if (employeeIds.length > 0) {
      await supabase.from('goal_tiers').delete().in('employee_id', employeeIds);
    }

    await supabase.from('commission_rules').delete().eq('tenant_id', tenantId);
    if (employeeIds.length > 0) {
      await supabase.from('commission_rules').delete().in('employee_id', employeeIds);
    }

    // 4. Deletar employees (resolve violação de foreign key 'employees_user_id_fkey' em users!)
    await supabase.from('employees').delete().eq('tenant_id', tenantId);
    if (userIds.length > 0) {
      await supabase.from('employees').delete().in('user_id', userIds);
    }
    if (employeeIds.length > 0) {
      await supabase.from('employees').delete().in('id', employeeIds);
    }

    // 5. Deletar sessões ativas
    await supabase.from('active_sessions').delete().eq('tenant_id', tenantId);
    if (userIds.length > 0) {
      await supabase.from('active_sessions').delete().in('user_id', userIds);
    }

    // 6. Deletar dados operacionais da loja
    await supabase.from('service_orders').delete().eq('tenant_id', tenantId);
    await supabase.from('sales').delete().eq('tenant_id', tenantId);
    await supabase.from('products').delete().eq('tenant_id', tenantId);
    await supabase.from('transactions').delete().eq('tenant_id', tenantId);
    await supabase.from('customers').delete().eq('tenant_id', tenantId);
    await supabase.from('suppliers').delete().eq('tenant_id', tenantId);
    await supabase.from('cloud_data').delete().eq('tenant_id', tenantId);
    await supabase.from('tenant_limits').delete().eq('tenant_id', tenantId);

    // 7. Deletar usuários da loja
    await supabase.from('users').delete().eq('tenant_id', tenantId);
    if (userIds.length > 0) {
      await supabase.from('users').delete().in('id', userIds);
    }

    // 8. Deletar o tenant
    const { error: tenantErr } = await supabase
      .from('tenants')
      .delete()
      .eq('id', tenantId);

    if (tenantErr) throw tenantErr;

    res.json({ success: true, message: 'Loja e todos os seus dados excluídos com sucesso.' });
  } catch (err: any) {
    console.error('Delete tenant error:', err);
    res.status(500).json({ success: false, message: err.message || 'Erro ao deletar loja.' });
  }
});

// Tracking API
app.get('/api/os-tracking/:token', async (req, res) => {
  const { token } = req.params;
  const cleanToken = (token || '').trim();
  console.log('Fetching tracking for token:', cleanToken);

  try {
    // 1. Try finding by tracking_token first
    let { data: order, error } = await supabase
      .from('service_orders')
      .select('id, tenant_id, customer_name, phone_number, device_brand, device_model, defect, repair_details, status, public_notes, created_at, entry_date, exit_date, total, photos, finished_photos, is_tracking_enabled, checklist')
      .eq('tracking_token', cleanToken)
      .maybeSingle();

    // 2. Fallback: if not found, try finding by OS ID directly
    if (!order) {
      const { data: fallbackOrder, error: fallbackError } = await supabase
        .from('service_orders')
        .select('id, tenant_id, customer_name, phone_number, device_brand, device_model, defect, repair_details, status, public_notes, created_at, entry_date, exit_date, total, photos, finished_photos, is_tracking_enabled, checklist')
        .eq('id', cleanToken)
        .maybeSingle();

      if (fallbackError) {
        console.error('Supabase fallback error:', fallbackError);
      } else if (fallbackOrder) {
        order = fallbackOrder;
      }
    }

    if (error) {
      console.error('Supabase error:', error);
      throw error;
    }

    if (!order) {
      console.log('No order found for token:', cleanToken);
      return res.status(404).json({ error: 'Ordem de serviço não encontrada.' });
    }

    if (order.is_tracking_enabled === false) {
      return res.status(403).json({ error: 'O acompanhamento online para esta O.S. está temporariamente desativado.' });
    }

    // Extract diagnostic tests if stored in checklist
    let diagData: any = null;
    if (Array.isArray(order.checklist)) {
      for (const item of order.checklist) {
        if (typeof item === 'string' && item.startsWith('__DIAG_JSON__:')) {
          try {
            diagData = JSON.parse(item.substring(14));
          } catch (e) {}
        }
      }
    }

    // Fetch store / tenant information
    let storeInfo: { name: string; phone?: string; logo?: string } = {
      name: 'TICCELL Assistência Técnica'
    };

    if (order.tenant_id) {
      const [tenantRes, settingsRes] = await Promise.all([
        supabase.from('tenants').select('name, username').eq('id', order.tenant_id).maybeSingle(),
        supabase.from('cloud_data').select('data_json').eq('tenant_id', order.tenant_id).eq('store_key', 'settings').maybeSingle()
      ]);

      if (tenantRes.data) {
        storeInfo.name = tenantRes.data.name || tenantRes.data.username || storeInfo.name;
      }
      if (settingsRes.data?.data_json) {
        const s = settingsRes.data.data_json;
        if (s.storeName) storeInfo.name = s.storeName;
        if (s.phoneNumber) storeInfo.phone = s.phoneNumber;
        if (s.logo) storeInfo.logo = s.logo;
      }
    }

    res.json({
      id: order.id,
      customerName: order.customer_name,
      phoneNumber: order.phone_number,
      deviceBrand: order.device_brand,
      deviceModel: order.device_model,
      defect: order.defect,
      repairDetails: order.repair_details,
      status: order.status || 'Pendente',
      publicNotes: order.public_notes,
      createdAt: order.created_at,
      entryDate: order.entry_date,
      exitDate: order.exit_date,
      total: order.total,
      photos: order.photos || [],
      finishedPhotos: order.finished_photos || [],
      diagnosticTests: diagData,
      store: storeInfo
    });
  } catch (err: any) {
    console.error('Error fetching OS tracking:', err);
    res.status(500).json({ error: 'Erro ao buscar dados do acompanhamento' });
  }
});

// Endpoint para buscar dados e testes de hardware da O.S. (via QR Code / link externo)
app.options('/api/device-test/:idOrToken', (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  return res.status(200).end();
});

app.get('/api/device-test/:idOrToken', async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  const { idOrToken } = req.params;
  const cleanParam = decodeURIComponent(idOrToken || '').trim().replace(/^#/, '');

  try {
    let { data: order, error } = await supabase
      .from('service_orders')
      .select('id, tenant_id, customer_name, phone_number, device_brand, device_model, defect, repair_details, status, checklist, public_notes, created_at, entry_date, tracking_token')
      .eq('tracking_token', cleanParam)
      .maybeSingle();

    if (!order) {
      const { data: fallbackOrder, error: fallbackError } = await supabase
        .from('service_orders')
        .select('id, tenant_id, customer_name, phone_number, device_brand, device_model, defect, repair_details, status, checklist, public_notes, created_at, entry_date, tracking_token')
        .eq('id', cleanParam)
        .maybeSingle();

      if (fallbackError) console.error('Error in fallback order query:', fallbackError);
      if (fallbackOrder) order = fallbackOrder;
    }

    if (error) throw error;
    if (!order) return res.status(404).json({ success: false, error: 'Ordem de Serviço não encontrada.' });

    // Extrair diagnósticos existentes se houver
    let existingDiagnostics = null;
    let cleanChecklist: string[] = [];
    if (Array.isArray(order.checklist)) {
      for (const item of order.checklist) {
        if (typeof item === 'string' && item.startsWith('__DIAG_JSON__:')) {
          try {
            existingDiagnostics = JSON.parse(item.substring(14));
          } catch (e) {}
        } else {
          cleanChecklist.push(item);
        }
      }
    }

    let storeName = 'Assistência Técnica';
    if (order.tenant_id) {
      try {
        const { data: tenant } = await supabase.from('tenants').select('name, username').eq('id', order.tenant_id).maybeSingle();
        if (tenant) storeName = tenant.name || tenant.username || storeName;
      } catch (e) {}
    }

    res.json({
      success: true,
      order: {
        id: order.id,
        tenantId: order.tenant_id,
        customerName: order.customer_name,
        phoneNumber: order.phone_number,
        deviceBrand: order.device_brand,
        deviceModel: order.device_model,
        defect: order.defect,
        status: order.status,
        entryDate: order.entry_date,
        createdAt: order.created_at,
        checklist: cleanChecklist,
        diagnosticTests: existingDiagnostics,
        storeName
      }
    });
  } catch (err: any) {
    console.error('Error fetching device test data:', err);
    res.status(500).json({ success: false, error: 'Erro ao buscar dados do teste de hardware.' });
  }
});

// Endpoint para salvar resultados dos testes de hardware diretamente na O.S. do cliente
app.post('/api/device-test/:idOrToken', async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  const { idOrToken } = req.params;
  const { diagnosticResults } = req.body;
  const cleanParam = decodeURIComponent(idOrToken || '').trim().replace(/^#/, '');

  if (!diagnosticResults || !diagnosticResults.tests) {
    return res.status(400).json({ success: false, error: 'Resultados dos testes são obrigatórios.' });
  }

  try {
    let { data: order, error } = await supabase
      .from('service_orders')
      .select('id, tenant_id, customer_name, checklist')
      .eq('tracking_token', cleanParam)
      .maybeSingle();

    if (!order) {
      const { data: fallbackOrder } = await supabase
        .from('service_orders')
        .select('id, tenant_id, customer_name, checklist')
        .eq('id', cleanParam)
        .maybeSingle();
      if (fallbackOrder) order = fallbackOrder;
    }

    if (error) throw error;
    if (!order) return res.status(404).json({ success: false, error: 'Ordem de Serviço não encontrada.' });

    // Manter checklist anterior do usuário, removendo apenas entradas antigas de diagnóstico
    let currentChecklist: string[] = Array.isArray(order.checklist) ? [...order.checklist] : [];
    currentChecklist = currentChecklist.filter(item => {
      if (typeof item !== 'string') return false;
      if (item.startsWith('__DIAG_JSON__:')) return false;
      if (item.startsWith('🔍 [TESTE]')) return false;
      if (item.startsWith('📱 Touch:') || item.startsWith('✌️ Multi-touch:') || item.startsWith('🎤 Microfone:')) return false;
      if (item.startsWith('🔊 Alto-falante:') || item.startsWith('📞 Fone Auricular:') || item.startsWith('📶 Wi-Fi:')) return false;
      if (item.startsWith('👁️ Sensor de Presença:') || item.startsWith('🔐 Biometria:')) return false;
      return true;
    });

    const tests = diagnosticResults.tests;
    const testChecklistItems: string[] = [];

    const getStatusLabel = (s: string) => s === 'passed' ? 'Aprovado' : s === 'failed' ? 'Reprovado' : 'Não Testado';

    if (tests.touch) {
      testChecklistItems.push(`📱 Touch: ${getStatusLabel(tests.touch.status)} (${tests.touch.details || '100% grade'})`);
    }
    if (tests.multitouch) {
      testChecklistItems.push(`✌️ Multi-touch: ${getStatusLabel(tests.multitouch.status)} (${tests.multitouch.details || 'Múltiplos toques'})`);
    }
    if (tests.mic) {
      testChecklistItems.push(`🎤 Microfone: ${getStatusLabel(tests.mic.status)}`);
    }
    if (tests.speaker) {
      testChecklistItems.push(`🔊 Alto-falante: ${getStatusLabel(tests.speaker.status)}`);
    }
    if (tests.earpiece) {
      testChecklistItems.push(`📞 Fone Auricular: ${getStatusLabel(tests.earpiece.status)}`);
    }
    if (tests.wifi) {
      testChecklistItems.push(`📶 Wi-Fi / Rede: ${getStatusLabel(tests.wifi.status)} (${tests.wifi.details || 'Conectado'})`);
    }
    if (tests.proximity) {
      testChecklistItems.push(`👁️ Sensor de Presença: ${getStatusLabel(tests.proximity.status)}`);
    }
    if (tests.biometrics) {
      testChecklistItems.push(`🔐 Biometria: ${getStatusLabel(tests.biometrics.status)} (${tests.biometrics.details || 'Sensor biométrico'})`);
    }

    // Montar checklist atualizado
    const updatedChecklist = [
      ...currentChecklist,
      ...testChecklistItems,
      `__DIAG_JSON__:${JSON.stringify(diagnosticResults)}`
    ];

    const { error: updateError } = await supabase
      .from('service_orders')
      .update({ checklist: updatedChecklist })
      .eq('id', order.id);

    if (updateError) throw updateError;

    res.json({
      success: true,
      message: 'Resultados dos testes de hardware salvos com sucesso na O.S.!',
      orderId: order.id,
      updatedChecklist: updatedChecklist.filter(i => !i.startsWith('__DIAG_JSON__:')),
      diagnosticResults
    });
  } catch (err: any) {
    console.error('Error saving device test results:', err);
    res.status(500).json({ success: false, error: 'Erro ao salvar resultados dos testes na O.S.' });
  }
});

app.post('/api/suppliers', async (req, res) => {
  const { tenantId, supplier } = req.body;
  if (!tenantId) {
    return res.status(400).json({ error: 'tenantId is required' });
  }

  try {
    const result = await OnlineDB.upsertSupplier(tenantId, supplier);
    res.json(result);
  } catch (err: any) {
    console.error('Error saving supplier:', err);
    res.status(500).json({ success: false, message: err.message || 'Error saving supplier' });
  }
});

app.delete('/api/suppliers/:id', async (req, res) => {
  const { id } = req.params;
  if (!id) {
    return res.status(400).json({ error: 'id is required' });
  }

  try {
    const result = await OnlineDB.deleteSupplier(id);
    res.json(result);
  } catch (err: any) {
    console.error('Error deleting supplier:', err);
    res.status(500).json({ success: false, message: err.message || 'Error deleting supplier' });
  }
});

app.post('/api/create-preference', async (req, res) => {
  try {
    const { title, unit_price, quantity, tenantId, planType } = req.body;

    const token = await getMPAccessToken();
    if (!token) {
      return res.status(500).json({ 
        error: 'Token do Mercado Pago não configurado.',
        details: 'Adicione a variável MERCADO_PAGO_ACCESS_TOKEN nas configurações ou configure o Access Token do Mercado Pago no painel SuperAdmin.'
      });
    }

    const origin = req.get('origin') || (req.get('referer') ? new URL(req.get('referer') as string).origin : null);
    const host = req.get('host');
    const protocol = host?.includes('localhost') ? 'http' : 'https';
    const fallbackUrl = `${protocol}://${host}`;
    // No .exe o endereço local (127.0.0.1) é recusado pelo Mercado Pago como retorno automático.
    // Por isso usa o endereço público do sistema (Vercel) quando estiver embutido.
    const publicBase = process.env.LC_PUBLIC_URL || (process.env.LC_EMBEDDED ? (process.env.LC_UPDATE_URL || 'https://lojascloud-1d7d.vercel.app') : '');
    const baseUrl = publicBase ? publicBase.replace(/\/+$/, '') : (origin || fallbackUrl);

    const preference = {
      items: [
        {
          id: planType,
          title: title,
          unit_price: Number(unit_price),
          quantity: Number(quantity),
        },
      ],
      back_urls: {
        success: `${baseUrl}/`,
        failure: `${baseUrl}/`,
        pending: `${baseUrl}/`
      },
      auto_return: 'approved' as 'approved',
      external_reference: `${tenantId}|${planType}`
    };

    const client = await getMPClient();
    const preferenceClient = new Preference(client);
    console.log('Creating preference for:', { tenantId, planType, unit_price });
    
    const response = await preferenceClient.create({ body: preference });
    console.log('Preference created successfully:', response.id);
    
    res.json({ id: response.id, init_point: response.init_point });

  } catch (error: any) {
    console.error('Error creating Mercado Pago preference:', error);
    const errorMessage = error.message || 'Failed to create payment preference.';
    res.status(500).json({ error: errorMessage, details: error });
  }
});

app.post(['/api/webhook', '/api/webhook/'], async (req, res) => {
  try {
    const payment = req.body;

    if (payment?.type === 'payment' || payment?.action === 'payment.updated') {
      const client = await getMPClient();
      const paymentClient = new Payment(client);
      const paymentId = payment?.data?.id || payment?.id;
      
      if (paymentId) {
        const data = await paymentClient.get({ id: paymentId });
        const externalReference = data.external_reference;
        const status = data.status;

        if (externalReference && status === 'approved') {
          const [tenantId, planType] = externalReference.split('|');
          
          // Verifica se é pacote de créditos de IA (ex: ai_credits_50, ai_credits_150, etc.)
          if (planType && planType.startsWith('ai_credits_')) {
            const amount = parseInt(planType.replace('ai_credits_', ''), 10);
            if (!isNaN(amount) && amount > 0) {
              await OnlineDB.addAICredits(tenantId, amount);
              console.log(`IA Credits updated successfully for tenant ${tenantId}: +${amount} credits`);
            }
          } else {
            const plans = {
              monthly: 1,
              quarterly: 3,
              yearly: 12
            };

            const months = plans[planType as keyof typeof plans];

            if (months) {
              const expiresAt = new Date();
              expiresAt.setMonth(expiresAt.getMonth() + months);

              // Update tenant subscription in your database
              await OnlineDB.updateSubscription(tenantId, months, planType as any);
              console.log(`Subscription updated successfully for tenant ${tenantId}`);
            }
          }
        } else {
          console.log(`Payment ${paymentId} status is ${status}, not updating subscription/credits.`);
        }
      }
    }
    res.status(200).send('OK');
  } catch (error) {
    console.error('Error processing webhook:', error);
    // Always return 200 to MercadoPago to acknowledge receipt, even if processing fails
    res.status(200).send('OK');
  }
});

const resolvePublicBaseUrl = (req: express.Request) => {
  if (process.env.APP_URL) {
    return process.env.APP_URL.replace(/\/$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string)?.split(',')[0]?.trim() || req.protocol || 'https';
  const host = req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
};

app.get('/robots.txt', (req, res) => {
  const baseUrl = resolvePublicBaseUrl(req);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /api/',
      '',
      'User-agent: Googlebot',
      'Allow: /',
      'Disallow: /api/',
      '',
      'User-agent: Bingbot',
      'Allow: /',
      'Disallow: /api/',
      '',
      `Sitemap: ${baseUrl}/sitemap.xml`
    ].join('\n')
  );
});

app.get('/sitemap.xml', (req, res) => {
  const baseUrl = resolvePublicBaseUrl(req);
  const lastMod = new Date().toISOString().split('T')[0];
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${baseUrl}/</loc>
    <lastmod>${lastMod}</lastmod>
    <changefreq>daily</changefreq>
    <priority>1.0</priority>
  </url>
</urlset>`);
});

async function startServer() {
  // Vite middleware for development
  if (process.env.NODE_ENV !== 'production') {
    // Serve a basic service worker in dev to prevent MIME type errors if the plugin fails
    app.get('/sw.js', (req, res) => {
      res.setHeader('Content-Type', 'application/javascript');
      res.setHeader('Service-Worker-Allowed', '/');
      res.send(`
        self.addEventListener('install', (event) => {
          self.skipWaiting();
          console.log('Dev SW installed');
        });
        self.addEventListener('activate', (event) => {
          event.waitUntil(self.clients.claim());
          console.log('Dev SW activated');
        });
        self.addEventListener('fetch', (event) => {
          // Pass through requests in dev
        });
      `);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { 
        middlewareMode: true,
        hmr: false,
        proxy: {}
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // Production: Serve static files from dist
    const distPath = process.env.LC_DIST_PATH || path.join(__dirname, 'dist');
    console.log('Production mode: Serving static files from', distPath);

    // Serve service worker and manifest explicitly to ensure correct MIME types and no caching issues
    // Defined BEFORE express.static to ensure headers are applied
    app.get('/sw.js', (req, res) => {
      res.setHeader('Content-Type', 'application/javascript');
      res.setHeader('Service-Worker-Allowed', '/');
      
      const swPath = path.join(distPath, 'sw.js');
      if (fs.existsSync(swPath)) {
        res.sendFile(swPath, (err) => {
          if (err) {
            console.error('Error serving sw.js:', err);
            res.status(404).end();
          }
        });
      } else {
        // Fallback to a no-op service worker if the file is missing in dist
        res.send(`
          self.addEventListener('install', (event) => {
            self.skipWaiting();
          });
          self.addEventListener('activate', (event) => {
            event.waitUntil(self.clients.claim());
          });
          self.addEventListener('fetch', (event) => {
            // No-op fetch handler
          });
        `);
      }
    });

    app.get('/manifest.webmanifest', (req, res) => {
      console.log('Serving manifest.webmanifest');
      res.setHeader('Content-Type', 'application/manifest+json');
      res.sendFile(path.join(distPath, 'manifest.webmanifest'), (err) => {
        if (err) {
          console.error('Error serving manifest.webmanifest:', err);
          res.status(404).end();
        }
      });
    });

    app.use(express.static(distPath));

    // SPA fallback for production
    app.get(/(.*)/, (req, res) => {
      if (req.path.startsWith('/api')) {
        return res.status(404).json({ error: 'API route not found' });
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, process.env.LC_EMBEDDED ? '127.0.0.1' : '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

process.on('unhandledRejection', (reason) => {
  console.error('[server] Unhandled promise rejection:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[server] Uncaught exception:', err);
});

startServer().catch((err) => {
  console.error('[server] Failed to start:', err);
});
