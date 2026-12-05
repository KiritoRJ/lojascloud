function lcCors(req: any, res: any): boolean {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept');
  res.setHeader('Access-Control-Max-Age', '86400');
  if (req.method === 'OPTIONS') { res.statusCode = 204; res.end(); return true; }
  return false;
}
import { MercadoPagoConfig, Payment } from 'mercadopago';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://lawcmqsjhwuhogsukhbf.supabase.co';
const SUPABASE_KEY = process.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_c2wQfanSj96FRWqoCq9KIw_2FhxuRBv';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const getAccessToken = async (): Promise<string | null> => {
  const envToken = 
    process.env.MERCADO_PAGO_ACCESS_TOKEN || 
    process.env.MP_ACCESS_TOKEN ||
    process.env.VITE_MERCADO_PAGO_ACCESS_TOKEN;
  
  if (envToken && typeof envToken === 'string' && envToken.trim().length > 10) {
    return envToken.trim();
  }

  try {
    const { data } = await supabase
      .from('cloud_data')
      .select('data_json')
      .eq('tenant_id', 'SYSTEM')
      .eq('store_key', 'global_plans')
      .maybeSingle();

    const dbToken = data?.data_json?.mercadoPagoAccessToken;
    if (dbToken && typeof dbToken === 'string' && dbToken.trim().length > 10) {
      return dbToken.trim();
    }
  } catch (err) {
    console.error('Erro ao buscar token do Mercado Pago no banco:', err);
  }

  return null;
};

export default async function handler(req: any, res: any) {
  if (lcCors(req, res)) return;
  if (req.method !== 'POST') {
    return res.status(405).send('Method not allowed');
  }

  try {
    const payment = req.body;

    if (payment?.type === 'payment' || payment?.action === 'payment.updated') {
      const token = await getAccessToken();
      const client = new MercadoPagoConfig({ accessToken: token || '' });
      const paymentClient = new Payment(client);
      
      const paymentId = payment?.data?.id || payment?.id;

      if (paymentId) {
        const data = await paymentClient.get({ id: paymentId });

        if (!data) {
          console.error(`Payment with ID ${paymentId} not found.`);
          return res.status(200).send('OK'); // Acknowledge webhook, but stop processing
        }

        const externalReference = data.external_reference;
        const status = data.status;

        if (externalReference && status === 'approved') {
          const [tenantId, planType] = externalReference.split('|');

          // Verifica se é pacote de créditos de IA
          if (planType && planType.startsWith('ai_credits_')) {
            const amount = parseInt(planType.replace('ai_credits_', ''), 10);
            if (!isNaN(amount) && amount > 0) {
              const { data: existingData } = await supabase
                .from('cloud_data')
                .select('data_json')
                .eq('tenant_id', tenantId)
                .eq('store_key', 'ai_credits')
                .maybeSingle();

              const current = Number(existingData?.data_json?.credits || 0);
              const updated = current + amount;

              await supabase
                .from('cloud_data')
                .upsert({
                  tenant_id: tenantId,
                  store_key: 'ai_credits',
                  data_json: { credits: updated },
                  updated_at: new Date().toISOString()
                }, { onConflict: 'tenant_id,store_key' });

              console.log(`IA Credits updated successfully on Vercel for tenant ${tenantId}: +${amount}`);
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

              const { error } = await supabase
                .from('tenants')
                .update({
                  subscription_status: 'active',
                  subscription_expires_at: expiresAt.toISOString(),
                  last_plan_type: planType
                })
                .eq('id', tenantId);

              if (error) {
                console.error('Error updating subscription in Supabase:', error);
              } else {
                console.log(`Subscription updated successfully for tenant ${tenantId}`);
              }
            }
          }
        } else {
          console.log(`Payment ${paymentId} status is ${status}, not updating subscription.`);
        }
      }
    }
    res.status(200).send('OK');
  } catch (error) {
    console.error('Error processing webhook:', error);
    res.status(200).send('OK');
  }
}
