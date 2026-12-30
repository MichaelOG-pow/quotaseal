import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, http, parseAbi } from 'viem';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');
const PORT = Number(process.env.PORT || 3000);

const BSC_TESTNET_RPC = process.env.BSC_TESTNET_RPC_URL || 'https://bsc-testnet-rpc.publicnode.com';
const CUSDC_MOCK = '0xbD875FBC6048461f703691793049Da082CeF9e78';

const app = express();
app.use(express.json({ limit: '1mb' }));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'quotaseal-web',
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
    bscTestnetChainId: 97,
    cUSDCMock: CUSDC_MOCK,
  });
});

app.get('/api/chain/bsc-status', async (_req, res) => {
  try {
    const client = createPublicClient({ transport: http(BSC_TESTNET_RPC, { timeout: 6000 }) });
    const abi = parseAbi([
      'function name() view returns (string)',
      'function symbol() view returns (string)',
      'function decimals() view returns (uint8)',
    ]);
    const [blockNumber, symbol, decimals] = await Promise.all([
      client.getBlockNumber(),
      client.readContract({ address: CUSDC_MOCK, abi, functionName: 'symbol' }),
      client.readContract({ address: CUSDC_MOCK, abi, functionName: 'decimals' }),
    ]);
    res.json({
      connected: true,
      chainId: 97,
      rpc: BSC_TESTNET_RPC,
      blockNumber: blockNumber.toString(),
      cUSDCMock: CUSDC_MOCK,
      tokenSymbol: symbol,
      tokenDecimals: Number(decimals),
    });
  } catch (err) {
    res.json({
      connected: false,
      chainId: 97,
      cUSDCMock: CUSDC_MOCK,
      error: err instanceof Error ? err.message : 'RPC unreachable',
    });
  }
});

function buildFallbackPlan(brief) {
  const lower = String(brief || '').toLowerCase();
  if (lower.includes('port') || lower.includes('apparel') || lower.includes('west coast')) {
    return [
      {
        vendorId: 'harborline',
        amountUsd: 190,
        memoTag: 'LA-LB-DWELL-PANEL',
        rationale: 'Acquire Port of Los Angeles & Long Beach container dwell times for US apparel importers.',
      },
      {
        vendorId: 'clearsky',
        amountUsd: 240,
        memoTag: 'I10-INTERMODAL-RATES',
        rationale: 'Pull I-10 Southern California-to-Dallas intermodal drayage and spot freight telemetry.',
      },
      {
        vendorId: 'meridian',
        amountUsd: 180,
        memoTag: 'SEC-10Q-APPAREL',
        rationale: 'Query Q4 SEC 10-Q inventory footnotes for 8 US department-store chains.',
      },
      {
        vendorId: 'harborline',
        amountUsd: 230,
        memoTag: 'CUSTOMS-MANIFEST-BULK',
        rationale: 'Request expanded US Customs bill-of-lading archive (intentionally tests HarborLine vendor cap).',
      },
    ];
  }
  if (lower.includes('cold-chain') || lower.includes('grocery') || lower.includes('midwest')) {
    return [
      {
        vendorId: 'clearsky',
        amountUsd: 290,
        memoTag: 'MIDWEST-REEFER-INDEX',
        rationale: 'Buy Midwest refrigerated truckload delay telemetry across Chicago, Des Moines, and Kansas City.',
      },
      {
        vendorId: 'pulsegrid',
        amountUsd: 210,
        memoTag: 'US-GROCERY-FOOTFALL',
        rationale: 'License US supermarket foot-traffic index across 18 Midwest metro areas.',
      },
      {
        vendorId: 'meridian',
        amountUsd: 165,
        memoTag: 'SEC-10K-GROCERS',
        rationale: 'Extract gross-margin and spoilage commentary from US public grocery filings.',
      },
      {
        vendorId: 'pulsegrid',
        amountUsd: 320,
        memoTag: 'US-ZIP-PANEL-FULL',
        rationale: 'Attempt full 5-digit US ZIP-level consumer basket panel (tests vendor cap / budget ceiling).',
      },
    ];
  }
  return [
    {
      vendorId: 'meridian',
      amountUsd: 210,
      memoTag: 'SEC-10K-US-RETAIL',
      rationale: 'Pull Q4 2026 SEC 10-K filings for top 10 US retail chains to benchmark operating margins.',
    },
    {
      vendorId: 'clearsky',
      amountUsd: 275,
      memoTag: 'US-FREIGHT-SPOT',
      rationale: 'Purchase US interstate truckload spot rates and winter weather delay telemetry.',
    },
    {
      vendorId: 'pulsegrid',
      amountUsd: 230,
      memoTag: 'US-MSA-FOOTFALL',
      rationale: 'Acquire December US metro shopping-center foot-traffic panel across 25 US MSAs.',
    },
    {
      vendorId: 'meridian',
      amountUsd: 260,
      memoTag: 'SEC-8K-DEEP-ARCHIVE',
      rationale: 'Request premium 5-year US SEC 8-K M&A archive (tests Meridian encrypted per-vendor cap).',
    },
  ];
}

app.post('/api/agent/run', async (req, res) => {
  const brief = String(req.body?.brief || 'Q4 2026 US Retail & Freight Margin Outlook').slice(0, 600);
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey) {
    return res.json({
      source: 'deterministic-planner',
      model: 'local-us-research-planner',
      note: 'GEMINI_API_KEY is not set on this deployment; using deterministic US research planner.',
      brief,
      purchases: buildFallbackPlan(brief),
    });
  }

  try {
    const prompt = [
      'You are an autonomous US market-research AI agent operating under an ENCRYPTED on-chain cUSDC budget (you do NOT know the secret monthly budget or secret per-vendor caps).',
      'Available US data vendors (use ONLY these exact vendorId values):',
      '- "meridian": Meridian SEC Filings API (US Equities & 10-K/10-Q, New York NY)',
      '- "clearsky": ClearSky US Freight Telemetry (US Supply Chain & Weather, Chicago IL)',
      '- "pulsegrid": PulseGrid US Retail Foot-Traffic (US Consumer Analytics, Austin TX)',
      '- "harborline": HarborLine US Port Dwell Feed (US Maritime & Customs, Long Beach CA)',
      '',
      `Research brief: ${brief}`,
      '',
      'Return ONLY valid JSON with shape: {"purchases":[{"vendorId":"meridian|clearsky|pulsegrid|harborline","amountUsd":number,"memoTag":"SHORT-UPPER-TAG","rationale":"1 concise sentence using US examples"}]}',
      'Include exactly 4 purchases between $120 and $340 USD each so at least one purchase tests a vendor cap or monthly budget ceiling.',
    ].join('\n');

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
            responseMimeType: 'application/json',
          },
        }),
      }
    );

    if (!response.ok) {
      throw new Error(`Gemini HTTP ${response.status}`);
    }
    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    const parsed = JSON.parse(rawText);
    const validIds = new Set(['meridian', 'clearsky', 'pulsegrid', 'harborline']);
    const purchases = (Array.isArray(parsed?.purchases) ? parsed.purchases : [])
      .filter((p) => validIds.has(p.vendorId) && Number(p.amountUsd) > 0)
      .slice(0, 5)
      .map((p) => ({
        vendorId: String(p.vendorId),
        amountUsd: Math.min(600, Math.max(25, Math.round(Number(p.amountUsd)))),
        memoTag: String(p.memoTag || 'US-DATA-QUERY').toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24),
        rationale: String(p.rationale || 'Acquire US dataset for research brief.').slice(0, 220),
      }));

    if (purchases.length === 0) throw new Error('Empty Gemini purchase plan');

    return res.json({
      source: 'gemini-2.5-flash',
      model: 'gemini-2.5-flash',
      brief,
      purchases,
    });
  } catch (err) {
    return res.json({
      source: 'deterministic-planner-fallback',
      model: 'local-us-research-planner',
      note: 'Fell back to deterministic US research planner.',
      brief,
      purchases: buildFallbackPlan(brief),
    });
  }
});

app.use(express.static(distDir));
app.get('*', (_req, res) => {
  res.sendFile(path.join(distDir, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`QuotaSeal server listening on http://0.0.0.0:${PORT}`);
});
