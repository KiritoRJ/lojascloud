function lcCors(req: any, res: any): boolean {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return true; }
  return false;
}
import { createClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || 'https://lawcmqsjhwuhogsukhbf.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || 'sb_publishable_c2wQfanSj96FRWqoCq9KIw_2FhxuRBv';

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const hashPassword = async (password: string) => {
  const salt = await bcrypt.genSalt(10);
  return await bcrypt.hash(password, salt);
};

const comparePassword = async (password: string, hash: string) => {
  if (!hash) return false;
  if (hash.startsWith('$2a$') || hash.startsWith('$2b$')) {
    return await bcrypt.compare(password, hash);
  }
  return password === hash;
};

export default async function handler(req: any, res: any) {
  if (lcCors(req, res)) return;
  // CORS headers
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const url = req.url || '';
  let action = req.query?.action;
  if (!action) {
    if (url.includes('register-tenant')) action = 'register-tenant';
    else if (url.includes('verify-admin')) action = 'verify-admin';
    else if (url.includes('change-super-password')) action = 'change-super-password';
    else if (url.includes('change-password')) action = 'change-password';
    else if (url.includes('upsert-user')) action = 'upsert-user';
    else action = 'login';
  }

  // 1. ACTION: LOGIN
  if (action === 'login') {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ success: false, message: 'Usuário e senha são obrigatórios.' });
    }

    const cleanUser = String(username).trim().toLowerCase();

    try {
      const { data, error } = await supabase
        .from('users')
        .select('*, tenants(*, tenant_limits(*))')
        .eq('username', cleanUser)
        .maybeSingle();

      if (error) {
        console.error('Supabase error on login:', error);
        return res.status(500).json({ success: false, message: 'Erro ao consultar banco de dados: ' + error.message });
      }

      if (!data) {
        return res.status(401).json({ success: false, message: 'Usuário ou senha incorretos.' });
      }

      const isMatch = await comparePassword(String(password).trim(), data.password);
      if (!isMatch) {
        return res.status(401).json({ success: false, message: 'Usuário ou senha incorretos.' });
      }

      const tenant = data.tenants;
      const limits = tenant?.tenant_limits;
      const expiresAt = tenant?.subscription_expires_at;
      const isExpired = expiresAt ? new Date(expiresAt) < new Date() : false;

      let userAllowedTabs: Record<string, boolean> | undefined = undefined;
      if (data.tenant_id && data.role === 'colaborador') {
        try {
          const { data: empRow } = await supabase
            .from('employees')
            .select('permissions')
            .eq('tenant_id', data.tenant_id)
            .eq('user_id', data.id)
            .maybeSingle();
          if (empRow?.permissions?.tabs && typeof empRow.permissions.tabs === 'object') {
            userAllowedTabs = empRow.permissions.tabs;
          }
        } catch (_) {}
      }

      return res.status(200).json({ 
        success: true, 
        type: data.role || 'admin', 
        tenant: data.tenant_id ? { 
          id: data.tenant_id, 
          userId: data.id,
          username: data.username,
          name: data.name || data.username,
          role: data.role,
          allowedTabs: userAllowedTabs,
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
      return res.status(500).json({ success: false, message: 'Erro interno ao realizar login: ' + (err?.message || err) });
    }
  }

  // 2. ACTION: VERIFY-ADMIN
  if (action === 'verify-admin') {
    const { tenantId, password, allowFiscalSupervisor } = req.body || {};

    try {
      const cleanPassword = String(password || '').trim();
      if (!cleanPassword) {
        return res.status(400).json({ success: false, message: 'Senha não informada.' });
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
          if (isMatch) return res.status(200).json({ success: true, isStoreAdmin: true, authorizedBy: storeAdmin.name || 'Administrador' });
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
                return res.status(200).json({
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
              return res.status(200).json({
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
              return res.status(200).json({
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
                return res.status(200).json({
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
      const { data: superAdmin } = await supabase
        .from('users')
        .select('password')
        .eq('role', 'super')
        .maybeSingle();

      if (superAdmin && superAdmin.password) {
        const isSuperMatch = await comparePassword(cleanPassword, superAdmin.password);
        if (isSuperMatch) {
          return res.status(200).json({ success: true, isSuperAdmin: true, authorizedBy: 'Super ADM' });
        }
      }

      return res.status(401).json({
        success: false,
        message: allowFiscalSupervisor
          ? 'Senha ou código de barras do cartão do Fiscal de Vendas incorreto.'
          : 'Senha de administrador ou Super ADM incorreta.'
      });
    } catch (err: any) {
      console.error('Verify admin error:', err);
      return res.status(500).json({ success: false, message: 'Erro ao verificar senha.' });
    }
  }

  // 3. ACTION: CHANGE-PASSWORD
  if (action === 'change-password') {
    const { tenantId, oldPassword, newPassword } = req.body || {};

    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('tenant_id', tenantId)
        .eq('role', 'admin')
        .maybeSingle();

      if (error) throw error;
      if (!data) return res.status(404).json({ success: false, message: 'Usuário administrador não encontrado.' });

      const isMatch = await comparePassword(String(oldPassword).trim(), data.password);
      if (!isMatch) return res.status(401).json({ success: false, message: 'Senha atual incorreta.' });

      const hashedNewPassword = await hashPassword(String(newPassword).trim());

      const { error: updateError } = await supabase
        .from('users')
        .update({ password: hashedNewPassword })
        .eq('id', data.id);

      if (updateError) throw updateError;

      return res.status(200).json({ success: true, message: 'Senha alterada com sucesso!' });
    } catch (err: any) {
      console.error('Change password error:', err);
      return res.status(500).json({ success: false, message: 'Erro ao alterar senha: ' + (err?.message || err) });
    }
  }

  // 4. ACTION: CHANGE-SUPER-PASSWORD
  if (action === 'change-super-password') {
    const { oldPassword, newPassword } = req.body || {};

    try {
      const { data, error } = await supabase
        .from('users')
        .select('*')
        .eq('role', 'super')
        .maybeSingle();

      if (error) throw error;
      if (!data) return res.status(404).json({ success: false, message: 'Super Admin não encontrado.' });

      const isMatch = await comparePassword(String(oldPassword).trim(), data.password);
      if (!isMatch) return res.status(401).json({ success: false, message: 'Senha atual incorreta.' });

      const hashedNewPassword = await hashPassword(String(newPassword).trim());

      const { error: updateError } = await supabase
        .from('users')
        .update({ password: hashedNewPassword })
        .eq('id', data.id);

      if (updateError) throw updateError;

      return res.status(200).json({ success: true, message: 'Senha do Super Admin alterada com sucesso!' });
    } catch (err: any) {
      console.error('Change super password error:', err);
      return res.status(500).json({ success: false, message: 'Erro ao alterar senha do Super Admin.' });
    }
  }

  // 5. ACTION: REGISTER-TENANT
  if (action === 'register-tenant') {
    const { id, storeName, adminUsername, adminPasswordPlain, logoUrl, phoneNumber } = req.body || {};

    if (!id || !storeName || !adminUsername || !adminPasswordPlain) {
      return res.status(400).json({ success: false, message: 'Campos obrigatórios ausentes.' });
    }

    try {
      const hashedPassword = await hashPassword(String(adminPasswordPlain).trim());
      
      let configuredTrialDays = 7;
      let trialLimits = { maxUsers: 1000, maxOS: 1000, maxProducts: 1000 };
      try {
        const { data: globalPlansRow } = await supabase
          .from('cloud_data')
          .select('data_json')
          .eq('tenant_id', 'SYSTEM')
          .eq('store_key', 'global_plans')
          .maybeSingle();
        const trialPlan = globalPlansRow?.data_json?.trial;
        if (trialPlan) {
          const parsedDays = Number(trialPlan.trialDays);
          if (Number.isFinite(parsedDays) && parsedDays > 0) {
            configuredTrialDays = Math.floor(parsedDays);
          }
          trialLimits = {
            maxUsers: Number(trialPlan.maxUsers) || 1000,
            maxOS: Number(trialPlan.maxOS) || 1000,
            maxProducts: Number(trialPlan.maxProducts) || 1000,
          };
        }
      } catch (_) {}

      const requestedDays = Number(req.body?.trialDays);
      const trialDays = Number.isFinite(requestedDays) && requestedDays > 0 ? Math.floor(requestedDays) : configuredTrialDays;
      const createdAt = new Date();
      const expiresAt = new Date(createdAt.getTime() + trialDays * 24 * 60 * 60 * 1000);

      const { error: tError } = await supabase
        .from('tenants')
        .insert([{
          id: id,
          store_name: storeName,
          logo_url: logoUrl,
          created_at: createdAt.toISOString(),
          subscription_status: 'trial',
          subscription_expires_at: expiresAt.toISOString(),
          phone_number: phoneNumber,
          enabled_features: {
            osTab: true,
            customersTab: true,
            stockTab: true,
            salesTab: true,
            financeTab: true,
            profiles: true,
            xmlExportImport: true,
            hideFinancialReports: false
          },
          max_users: trialLimits.maxUsers
        }]);

      if (tError) throw tError;

      await supabase
        .from('tenant_limits')
        .insert([{
          tenant_id: id,
          max_os: trialLimits.maxOS,
          max_products: trialLimits.maxProducts
        }]);

      const adminUserId = 'USR_ADM_' + Math.random().toString(36).substring(2, 7).toUpperCase();
      const { error: uError } = await supabase
        .from('users')
        .insert([{
          id: adminUserId,
          username: String(adminUsername).trim().toLowerCase(),
          name: storeName,
          password: hashedPassword,
          role: 'admin',
          tenant_id: id,
          store_name: storeName,
          photo: logoUrl || null
        }]);

      if (uError) throw uError;

      return res.status(200).json({ success: true, message: 'Loja registrada com sucesso!' });
    } catch (err: any) {
      console.error('Register tenant error:', err);
      return res.status(500).json({ success: false, message: 'Erro ao registrar loja: ' + (err?.message || err) });
    }
  }

  // 6. ACTION: UPSERT-USER
  if (action === 'upsert-user') {
    const { tenantId, storeName, user } = req.body || {};
    if (!user || !user.name) {
      return res.status(400).json({ success: false, message: 'Dados do usuário inválidos.' });
    }

    try {
      const baseName = user.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, '_');
      const username = (user.username || baseName + '_' + Math.random().toString(36).substr(2, 4)).trim().toLowerCase();
      
      let password = (user.password && user.password.trim() !== '') ? user.password : '123456';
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
      return res.status(200).json({ success: true, username });
    } catch (e: any) {
      console.error('Upsert user error:', e);
      return res.status(500).json({ success: false, message: e.message || 'Erro ao salvar usuário' });
    }
  }

  return res.status(404).json({ success: false, message: 'Ação de autenticação não encontrada.' });
}
