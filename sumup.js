// sumup.js – Anbindung an die SumUp Cloud API (Solo-Terminal)
// Doku: https://developer.sumup.com/terminal-payments/cloud-api

const BASE = 'https://api.sumup.com';

function friendlyMessage(status, data, text) {
  const raw = JSON.stringify(data ?? text ?? '');
  if (raw.includes('READER_OFFLINE')) return 'Terminal ist offline. Bitte Solo einschalten und mit WLAN/Mobilfunk verbinden.';
  if (raw.includes('READER_ACTION_TIMEOUT')) return 'Terminal reagiert nicht rechtzeitig. Bitte erneut versuchen.';
  if (raw.includes('READER_BUSY') || status === 409) return 'Terminal ist gerade beschäftigt. Bitte kurz warten.';
  if (status === 401) return 'SumUp-API-Schlüssel ist ungültig oder abgelaufen.';
  if (status === 403) return 'Keine Berechtigung für diese SumUp-Aktion (API-Schlüssel / Scopes prüfen).';
  const detail =
    data?.errors?.detail || data?.detail || data?.message || data?.error_message ||
    (Array.isArray(data) ? data.map((e) => e.message).join(', ') : null);
  return `SumUp-Fehler ${status}${detail ? `: ${detail}` : ''}`;
}

export function createSumUpPayments({ apiKey, merchantCode, affiliateKey, appId, publicUrl, currency = 'EUR', log = console }) {
  const mc = encodeURIComponent(merchantCode || '');
  const hasApi = Boolean(apiKey && merchantCode);
  const hasSwitch = Boolean(affiliateKey && appId);

  async function api(method, path, body) {
    if (!hasApi) {
      throw Object.assign(new Error('Dafür werden SUMUP_API_KEY und SUMUP_MERCHANT_CODE benötigt (Solo über Cloud API).'), { status: 400 });
    }
    const res = await fetch(BASE + path, {
      method,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(25_000),
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* kein JSON */ }
    if (!res.ok) {
      const e = new Error(friendlyMessage(res.status, data, text));
      e.status = res.status >= 500 ? 502 : res.status === 401 || res.status === 403 ? 502 : res.status;
      e.upstream = res.status;
      e.data = data;
      throw e;
    }
    return data;
  }

  const webhookUrl = publicUrl ? `${publicUrl.replace(/\/$/, '')}/api/sumup/webhook` : null;

  return {
    info: () => ({
      mode: 'live', merchant: merchantCode || null, webhook: Boolean(webhookUrl),
      affiliate: hasSwitch, cloud: hasApi, switch: hasSwitch,
    }),

    // Payment Switch (Solo Lite über die SumUp-App) braucht nur Affiliate-Key + App-ID.
    // Mit API-Schlüssel wird das Ergebnis zusätzlich bei SumUp gegengeprüft.
    canVerify: hasApi,
    switchConfig: () => (hasSwitch ? { affiliateKey, appId } : null),

    async startCheckout({ order, readerId, description }) {
      const body = {
        total_amount: { currency, minor_unit: 2, value: order.cardAmount ?? order.total },
        description,
      };
      if (affiliateKey && appId) {
        body.affiliate = {
          app_id: appId,
          key: affiliateKey,
          foreign_transaction_id: order.id,
          tags: { bon: String(order.number) },
        };
      }
      if (webhookUrl) body.return_url = webhookUrl;
      const res = await api('POST', `/v0.1/merchants/${mc}/readers/${encodeURIComponent(readerId)}/checkout`, body);
      const d = res?.data || res || {};
      if (!d.client_transaction_id) throw new Error('SumUp hat keine Transaktions-ID zurückgegeben');
      return { clientTransactionId: d.client_transaction_id, checkoutId: d.checkout_id || null };
    },

    async cancelCheckout({ readerId }) {
      if (!readerId) return;
      await api('POST', `/v0.1/merchants/${mc}/readers/${encodeURIComponent(readerId)}/terminate`);
    },

    // Wird sowohl beim Polling als auch nach jedem Webhook aufgerufen:
    // Der Webhook-Inhalt wird nie blind übernommen, sondern über die API bestätigt.
    async checkStatus(order) {
      const isSwitch = ['switch', 'app'].includes(order.sumup?.mode);
      const ref = isSwitch ? order.id : order.sumup?.clientTransactionId;
      if (!ref || !hasApi) return { status: 'pending' };
      const param = isSwitch ? 'foreign_transaction_id' : 'client_transaction_id';
      let t;
      try {
        t = await api('GET', `/v2.1/merchants/${mc}/transactions?${param}=${encodeURIComponent(ref)}`);
      } catch (e) {
        if (e.upstream === 404) return { status: 'pending' }; // Transaktion existiert noch nicht
        throw e;
      }
      const status = String(t?.status || '').toUpperCase();
      const simple = String(t?.simple_status || '').toUpperCase();
      const refs = { transactionCode: t?.transaction_code || null, transactionId: t?.id || null };
      if (status === 'SUCCESSFUL' || ['SUCCESSFUL', 'PAID_OUT'].includes(simple)) return { status: 'paid', ...refs };
      if (['FAILED', 'CANCELLED'].includes(status) || ['FAILED', 'CANCELLED', 'CANCEL_FAILED'].includes(simple))
        return { status: 'failed', failureReason: 'Zahlung abgelehnt oder abgebrochen', ...refs };
      return { status: 'pending' };
    },

    async listReaders() {
      const res = await api('GET', `/v0.1/merchants/${mc}/readers`);
      return res?.items || [];
    },

    async pairReader(code, name) {
      return api('POST', `/v0.1/merchants/${mc}/readers`, { pairing_code: code, name });
    },

    async unpairReader(id) {
      await api('DELETE', `/v0.1/merchants/${mc}/readers/${encodeURIComponent(id)}`);
    },

    async readerStatus(id) {
      const res = await api('GET', `/v0.1/merchants/${mc}/readers/${encodeURIComponent(id)}/status`);
      return res?.data || res;
    },
  };
}
