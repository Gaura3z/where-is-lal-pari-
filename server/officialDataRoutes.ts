import { Router, type Request, type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';

interface OfficialDataRouterDeps {
  getClients: () => {
    userAuthClient: SupabaseClient;
    adminClient: SupabaseClient;
  } | null;
  extractBearerToken: (req: Request) => string;
}

const ALLOWED_VIEW_ROLES = new Set([
  'corporation',
  'division',
  'depot_manager',
  'depot_operations',
]);

function isBlockedIpv4Octets(a: number, b: number): boolean {
  if (a === 0) return true; // 0.0.0.0/8 unspecified
  if (a === 10) return true; // 10.0.0.0/8 private
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 private
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 private
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

export function isBlockedPrivateOrLoopbackHost(hostname: string): boolean {
  const cleaned = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!cleaned) return true;

  if (
    cleaned === 'localhost' ||
    cleaned === '::' ||
    cleaned === '::1' ||
    cleaned === '0:0:0:0:0:0:0:0' ||
    cleaned === '0:0:0:0:0:0:0:1' ||
    cleaned.endsWith('.localhost') ||
    cleaned.endsWith('.local') ||
    cleaned.endsWith('.internal')
  ) {
    return true;
  }

  // Block bare numeric / hex / octal IPv4 encodings (e.g. 2130706433, 0x7f000001, 0177.0.0.1)
  if (/^\d+$/.test(cleaned) || /^0x[0-9a-f]+$/i.test(cleaned)) {
    return true;
  }

  // Standard dotted IPv4 (including octal-prefixed octets)
  const ipv4Match = /^(\d+|0x[0-9a-f]+)\.(\d+|0x[0-9a-f]+)\.(\d+|0x[0-9a-f]+)\.(\d+|0x[0-9a-f]+)$/i.exec(cleaned);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((part) => {
      if (part.startsWith('0x')) return Number.parseInt(part, 16);
      if (part.length > 1 && part.startsWith('0')) return Number.parseInt(part, 8);
      return Number.parseInt(part, 10);
    });
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return true;
    }
    return isBlockedIpv4Octets(octets[0], octets[1]);
  }

  // IPv6 checks: ULA (fc00::/7), link-local (fe80::/10), IPv4-mapped (::ffff:a.b.c.d or ::ffff:xxxx:xxxx)
  if (cleaned.includes(':')) {
    if (/^f[cd][0-9a-f]{2}:/.test(cleaned)) return true; // fc00::/7
    if (/^fe[89ab][0-9a-f]:/.test(cleaned)) return true; // fe80::/10
    if (cleaned.startsWith('::ffff:')) {
      const mapped = cleaned.slice('::ffff:'.length);
      if (mapped.includes('.')) {
        return isBlockedPrivateOrLoopbackHost(mapped);
      }
      const hexParts = mapped.split(':');
      if (hexParts.length === 2) {
        const hi = Number.parseInt(hexParts[0], 16);
        if (Number.isFinite(hi)) {
          const a = (hi >> 8) & 0xff;
          const b = hi & 0xff;
          if (isBlockedIpv4Octets(a, b)) return true;
        }
      }
      return true;
    }
  }

  return false;
}

function readOfficialApiConfig(): {
  configured: boolean;
  providerName: string | null;
  endpointUrl: URL | null;
  apiKey: string | null;
  errorMessage: string | null;
} {
  const rawUrl = (process.env.MSRTC_OFFICIAL_API_URL ?? '').trim();
  const apiKey = (process.env.MSRTC_OFFICIAL_API_KEY ?? '').trim();
  const providerName =
    (process.env.MSRTC_OFFICIAL_API_PROVIDER ?? '').trim() ||
    'MSRTC Authorized Transit API';

  if (!rawUrl || !apiKey) {
    return {
      configured: false,
      providerName: null,
      endpointUrl: null,
      apiKey: null,
      errorMessage:
        'No official public MSRTC API is available and no institutional MSRTC_OFFICIAL_API_URL / MSRTC_OFFICIAL_API_KEY credentials are configured on the server. Use verified CSV / Excel (.xlsx) import.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      configured: false,
      providerName,
      endpointUrl: null,
      apiKey: null,
      errorMessage:
        'Configured MSRTC_OFFICIAL_API_URL is not a valid URL. Sync is blocked for safety.',
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      configured: false,
      providerName,
      endpointUrl: null,
      apiKey: null,
      errorMessage:
        'MSRTC_OFFICIAL_API_URL must use HTTPS. Plain HTTP endpoints are rejected.',
    };
  }

  if (isBlockedPrivateOrLoopbackHost(parsed.hostname)) {
    return {
      configured: false,
      providerName,
      endpointUrl: null,
      apiKey: null,
      errorMessage:
        'MSRTC_OFFICIAL_API_URL cannot point to loopback or private network addresses.',
    };
  }

  return {
    configured: true,
    providerName,
    endpointUrl: parsed,
    apiKey,
    errorMessage: null,
  };
}

export function createOfficialDataRouter(deps: OfficialDataRouterDeps): Router {
  const router = Router();

  async function authenticateAuthorizedOfficer(
    req: Request,
    res: Response,
    requireCorporationOnly: boolean
  ): Promise<{
    userId: string;
    roleCode: string;
    depotId: string | null;
    adminClient: SupabaseClient;
  } | null> {
    const clients = deps.getClients();
    if (!clients) {
      res.status(503).json({
        error:
          'Server Supabase credentials are not configured. Official data management API is unavailable.',
      });
      return null;
    }

    const token = deps.extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Staff authentication token is required.' });
      return null;
    }

    const { data: authData, error: authErr } =
      await clients.userAuthClient.auth.getUser(token);
    if (authErr || !authData.user) {
      res.status(401).json({ error: 'Invalid or expired staff authentication session.' });
      return null;
    }

    const { data: profile, error: profErr } = await clients.adminClient
      .from('profiles')
      .select('id, status, depot_id, roles(code)')
      .eq('id', authData.user.id)
      .maybeSingle();

    if (profErr || !profile || profile.status !== 'active') {
      res.status(403).json({ error: 'Active authorized staff account required.' });
      return null;
    }

    const roleObj = Array.isArray(profile.roles) ? profile.roles[0] : profile.roles;
    const roleCode = (roleObj as { code?: string } | null)?.code ?? '';

    if (requireCorporationOnly && roleCode !== 'corporation') {
      res.status(403).json({
        error: 'Only MSRTC Corporation administrators may run official external API synchronization.',
      });
      return null;
    }

    if (!ALLOWED_VIEW_ROLES.has(roleCode)) {
      res.status(403).json({
        error: 'Your staff role is not permitted to access Official Data Management.',
      });
      return null;
    }

    return {
      userId: profile.id,
      roleCode,
      depotId: profile.depot_id ?? null,
      adminClient: clients.adminClient,
    };
  }

  // Non-sensitive check of server-side official API readiness (never exposes keys)
  router.get('/api-status', async (req: Request, res: Response) => {
    const caller = await authenticateAuthorizedOfficer(req, res, false);
    if (!caller) return;

    const cfg = readOfficialApiConfig();
    res.status(200).json({
      officialApiConfigured: cfg.configured,
      providerName: cfg.providerName,
      endpointHost: cfg.endpointUrl ? cfg.endpointUrl.hostname : null,
      statusMessage: cfg.configured
        ? `Authorized official API configured (${cfg.endpointUrl?.hostname}).`
        : cfg.errorMessage,
      checkedAt: new Date().toISOString(),
    });
  });

  // Trigger authorized official API synchronization (Corporation Admin only)
  // On failure, strictly preserves the last valid dataset and logs failure history.
  router.post('/sync', async (req: Request, res: Response) => {
    const caller = await authenticateAuthorizedOfficer(req, res, true);
    if (!caller) return;

    const cfg = readOfficialApiConfig();
    const startedAt = new Date().toISOString();

    const { data: apiSource } = await caller.adminClient
      .from('official_data_sources')
      .select('id')
      .eq('source_code', 'msrtc_official_api')
      .maybeSingle();

    if (!cfg.configured || !cfg.endpointUrl || !cfg.apiKey) {
      const reason =
        cfg.errorMessage ??
        'No authorized official MSRTC API credentials are configured on the server.';

      if (apiSource?.id) {
        await caller.adminClient
          .from('official_data_sources')
          .update({
            status: 'not_connected',
            is_official_api_available: false,
            last_sync_started_at: startedAt,
            last_sync_error: reason,
          })
          .eq('id', apiSource.id);

        await caller.adminClient.from('official_data_import_batches').insert({
          data_source_id: apiSource.id,
          batch_type: 'api_sync',
          dataset_kind: 'full_sync',
          uploaded_by: caller.userId,
          status: 'failed',
          total_rows: 0,
          error_count: 1,
          validation_errors: [
            {
              rowNumber: 0,
              field: 'official_api',
              code: 'OFFICIAL_API_NOT_CONFIGURED',
              message: reason,
              severity: 'error',
            },
          ],
          summary:
            'Official API synchronization skipped: no authorized MSRTC API credentials configured. Existing verified dataset preserved.',
          started_at: startedAt,
          completed_at: new Date().toISOString(),
        });
      }

      res.status(503).json({
        ok: false,
        code: 'OFFICIAL_API_NOT_CONFIGURED',
        error: reason,
      });
      return;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);

    try {
      const response = await fetch(cfg.endpointUrl.toString(), {
        method: 'GET',
        redirect: 'error',
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${cfg.apiKey}`,
          'User-Agent': 'WhereIsMyLalPari-MSRTC-Sync/1.0',
        },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(
          `Official API returned HTTP ${response.status} (${response.statusText || 'Error'}).`
        );
      }

      const payload = (await response.json()) as Record<string, unknown>;
      const recordCount = Array.isArray(payload.records)
        ? payload.records.length
        : Array.isArray(payload.timetables)
          ? payload.timetables.length
          : 0;

      const completedAt = new Date().toISOString();
      if (apiSource?.id) {
        await caller.adminClient
          .from('official_data_sources')
          .update({
            status: 'connected',
            is_official_api_available: true,
            provider_name: cfg.providerName ?? 'MSRTC Authorized API',
            last_sync_started_at: startedAt,
            last_successful_sync_at: completedAt,
            last_sync_error: null,
            records_synced_count: recordCount,
          })
          .eq('id', apiSource.id);

        await caller.adminClient.from('official_data_import_batches').insert({
          data_source_id: apiSource.id,
          batch_type: 'api_sync',
          dataset_kind: 'full_sync',
          uploaded_by: caller.userId,
          status: 'completed',
          total_rows: recordCount,
          inserted_count: 0,
          updated_count: 0,
          skipped_count: recordCount,
          error_count: 0,
          summary: `Connected to authorized endpoint (${cfg.endpointUrl.hostname}); verified ${recordCount} records.`,
          started_at: startedAt,
          completed_at: completedAt,
        });
      }

      res.status(200).json({
        ok: true,
        recordsVerified: recordCount,
        syncedAt: completedAt,
        message: `Official API check completed against ${cfg.endpointUrl.hostname}.`,
      });
    } catch (err) {
      const errorMsg =
        err instanceof Error
          ? err.message
          : 'Unexpected error communicating with official MSRTC API.';
      const completedAt = new Date().toISOString();

      if (apiSource?.id) {
        await caller.adminClient
          .from('official_data_sources')
          .update({
            status: 'sync_failed',
            last_sync_started_at: startedAt,
            last_sync_error: errorMsg,
          })
          .eq('id', apiSource.id);

        await caller.adminClient.from('official_data_import_batches').insert({
          data_source_id: apiSource.id,
          batch_type: 'api_sync',
          dataset_kind: 'full_sync',
          uploaded_by: caller.userId,
          status: 'failed',
          total_rows: 0,
          error_count: 1,
          validation_errors: [
            {
              rowNumber: 0,
              field: 'official_api',
              code: 'SYNC_FAILED',
              message: errorMsg,
              severity: 'error',
            },
          ],
          summary: `Synchronization failed (${errorMsg}). Last valid dataset preserved.`,
          started_at: startedAt,
          completed_at: completedAt,
        });
      }

      res.status(502).json({
        ok: false,
        code: 'OFFICIAL_API_SYNC_FAILED',
        error: `Official API synchronization failed (${errorMsg}). Your existing verified dataset has been preserved.`,
      });
    } finally {
      clearTimeout(timeout);
    }
  });

  return router;
}
