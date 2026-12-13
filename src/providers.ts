// Provedores que o Claude Code consegue usar: nativos (Anthropic, assinatura,
// Bedrock, Vertex, Foundry) e qualquer endpoint compatível com a API Messages
// da Anthropic (gateways, laboratórios de modelos, servidores locais).
// Módulo puro (sem vscode): testável com node:test.

import { FEATURED_MODELS } from './pure'

export type KeyEnv = 'ANTHROPIC_AUTH_TOKEN' | 'ANTHROPIC_API_KEY' | 'AWS_BEARER_TOKEN_BEDROCK' | 'ANTHROPIC_FOUNDRY_API_KEY'
export type FieldKey = 'awsRegion' | 'awsProfile' | 'vertexProject' | 'vertexRegion' | 'foundryResource'

export interface ProviderField { key: FieldKey; label: string; env: string; placeholder?: string; default?: string; required?: boolean }

export interface ProviderDef {
  id: string
  label: string
  group: 'Mangaba' | 'Anthropic & clouds' | 'Gateways' | 'Model labs' | 'Local' | 'Custom'
  detail: string
  /** Endpoint compatível com a API Messages (sem /v1). Vazio = definido pelo usuário. */
  baseUrl?: string
  /** O usuário pode trocar o endpoint (local, custom, router). */
  editableUrl?: boolean
  /** Nativo do Claude Code: não sobrescreve endpoint nem mapeia modelos. */
  native?: boolean
  keyEnv?: KeyEnv
  keyRequired?: boolean
  keyPattern?: RegExp
  keyHint?: string
  keyUrl?: string
  /** Lista de modelos ao vivo. {base} = endpoint efetivo. */
  modelsUrl?: string
  modelsAuth?: 'bearer' | 'x-api-key' | 'none'
  defaults: string[]
  env?: Record<string, string>
  fields?: ProviderField[]
  /** Token fictício para servidores locais que não exigem chave. */
  dummyToken?: string
  /** Login pela conta Claude (claude auth login). */
  login?: boolean
}

const ALIASES = ['opus', 'sonnet', 'haiku']

export const PROVIDERS: ProviderDef[] = [
  { id: 'mangaba-router', label: 'Mangaba Router', group: 'Mangaba', detail: 'Default. One mr-… key, Brazilian models (Titan, Coder, Raciocínio, Flash, Auto)',
    baseUrl: 'https://router.mangaba.ia.br', editableUrl: true, keyEnv: 'ANTHROPIC_AUTH_TOKEN', keyRequired: true,
    keyPattern: /^mr-[A-Za-z0-9_-]{8,}$/, keyHint: 'mr-…', keyUrl: 'https://mangabarouter.store',
    modelsUrl: '{base}/v1/models', modelsAuth: 'bearer', defaults: FEATURED_MODELS.map((m) => m.id) },

  { id: 'anthropic', label: 'Anthropic API', group: 'Anthropic & clouds', detail: 'Claude models with an Anthropic Console API key',
    native: true, keyEnv: 'ANTHROPIC_API_KEY', keyRequired: true, keyPattern: /^sk-ant-[A-Za-z0-9_-]{10,}$/, keyHint: 'sk-ant-…',
    keyUrl: 'https://console.anthropic.com/settings/keys', modelsUrl: 'https://api.anthropic.com/v1/models', modelsAuth: 'x-api-key',
    defaults: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'] },
  { id: 'claude-login', label: 'Claude subscription (Pro / Max / Team)', group: 'Anthropic & clouds', detail: 'Sign in with your Claude account, no API key',
    native: true, login: true, keyUrl: 'https://claude.ai', defaults: ALIASES },
  { id: 'bedrock', label: 'Amazon Bedrock', group: 'Anthropic & clouds', detail: 'Your AWS credentials (profile, SSO or Bedrock API key)',
    native: true, env: { CLAUDE_CODE_USE_BEDROCK: '1' }, keyEnv: 'AWS_BEARER_TOKEN_BEDROCK', keyRequired: false, keyHint: 'Bedrock API key (optional)',
    keyUrl: 'https://console.aws.amazon.com/bedrock', defaults: ALIASES,
    fields: [
      { key: 'awsRegion', label: 'AWS region', env: 'AWS_REGION', placeholder: 'us-east-1', default: 'us-east-1', required: true },
      { key: 'awsProfile', label: 'AWS profile (optional)', env: 'AWS_PROFILE', placeholder: 'default' },
    ] },
  { id: 'vertex', label: 'Google Vertex AI', group: 'Anthropic & clouds', detail: 'Your Google Cloud project (gcloud application-default credentials)',
    native: true, env: { CLAUDE_CODE_USE_VERTEX: '1' }, keyUrl: 'https://console.cloud.google.com/vertex-ai', defaults: ALIASES,
    fields: [
      { key: 'vertexProject', label: 'GCP project ID', env: 'ANTHROPIC_VERTEX_PROJECT_ID', placeholder: 'my-project', required: true },
      { key: 'vertexRegion', label: 'Vertex region', env: 'CLOUD_ML_REGION', placeholder: 'global', default: 'global', required: true },
    ] },
  { id: 'foundry', label: 'Microsoft Foundry (Azure)', group: 'Anthropic & clouds', detail: 'Claude on Azure: Foundry resource + API key or Entra ID',
    native: true, env: { CLAUDE_CODE_USE_FOUNDRY: '1' }, keyEnv: 'ANTHROPIC_FOUNDRY_API_KEY', keyRequired: false, keyHint: 'Foundry API key (optional with Entra ID)',
    keyUrl: 'https://ai.azure.com', defaults: ALIASES,
    fields: [{ key: 'foundryResource', label: 'Foundry resource name', env: 'ANTHROPIC_FOUNDRY_RESOURCE', placeholder: 'my-foundry-resource', required: true }] },

  { id: 'openrouter', label: 'OpenRouter', group: 'Gateways', detail: '400+ models from every lab with one key',
    baseUrl: 'https://openrouter.ai/api', keyEnv: 'ANTHROPIC_AUTH_TOKEN', keyRequired: true, keyPattern: /^sk-or-[A-Za-z0-9_-]{10,}$/, keyHint: 'sk-or-…',
    keyUrl: 'https://openrouter.ai/keys', modelsUrl: 'https://openrouter.ai/api/v1/models', modelsAuth: 'none', defaults: [] },
  { id: 'vercel', label: 'Vercel AI Gateway', group: 'Gateways', detail: 'Hundreds of models, Vercel billing and observability',
    baseUrl: 'https://ai-gateway.vercel.sh', keyEnv: 'ANTHROPIC_AUTH_TOKEN', keyRequired: true, keyUrl: 'https://vercel.com/dashboard/ai-gateway',
    modelsUrl: 'https://ai-gateway.vercel.sh/v1/models', modelsAuth: 'none', defaults: [] },

  { id: 'deepseek', label: 'DeepSeek', group: 'Model labs', detail: 'DeepSeek models through its Anthropic-compatible API',
    baseUrl: 'https://api.deepseek.com/anthropic', keyEnv: 'ANTHROPIC_AUTH_TOKEN', keyRequired: true, keyPattern: /^sk-[A-Za-z0-9]{10,}$/, keyHint: 'sk-…',
    keyUrl: 'https://platform.deepseek.com/api_keys', modelsUrl: 'https://api.deepseek.com/models', modelsAuth: 'bearer', defaults: ['deepseek-chat', 'deepseek-reasoner'] },
  { id: 'moonshot', label: 'Moonshot AI (Kimi)', group: 'Model labs', detail: 'Kimi models',
    baseUrl: 'https://api.moonshot.ai/anthropic', keyEnv: 'ANTHROPIC_AUTH_TOKEN', keyRequired: true, keyUrl: 'https://platform.moonshot.ai/console/api-keys',
    modelsUrl: 'https://api.moonshot.ai/v1/models', modelsAuth: 'bearer', defaults: [] },
  { id: 'zai', label: 'Z.ai (GLM)', group: 'Model labs', detail: 'GLM models, international endpoint',
    baseUrl: 'https://api.z.ai/api/anthropic', keyEnv: 'ANTHROPIC_AUTH_TOKEN', keyRequired: true, keyUrl: 'https://z.ai/manage-apikey/apikey-list',
    modelsUrl: 'https://api.z.ai/api/paas/v4/models', modelsAuth: 'bearer', defaults: [] },
  { id: 'zhipu', label: 'Zhipu BigModel (GLM, China)', group: 'Model labs', detail: 'GLM models, mainland China endpoint',
    baseUrl: 'https://open.bigmodel.cn/api/anthropic', keyEnv: 'ANTHROPIC_AUTH_TOKEN', keyRequired: true, keyUrl: 'https://open.bigmodel.cn/usercenter/apikeys',
    modelsUrl: 'https://open.bigmodel.cn/api/paas/v4/models', modelsAuth: 'bearer', defaults: [] },
  { id: 'minimax', label: 'MiniMax', group: 'Model labs', detail: 'MiniMax models',
    baseUrl: 'https://api.minimax.io/anthropic', keyEnv: 'ANTHROPIC_AUTH_TOKEN', keyRequired: true, keyUrl: 'https://platform.minimax.io/user-center/basic-information/interface-key',
    defaults: [] },
  { id: 'qwen', label: 'Alibaba Cloud (Qwen)', group: 'Model labs', detail: 'Qwen models via Model Studio (international)',
    baseUrl: 'https://dashscope-intl.aliyuncs.com/apps/anthropic', keyEnv: 'ANTHROPIC_AUTH_TOKEN', keyRequired: true, keyUrl: 'https://modelstudio.console.alibabacloud.com',
    modelsUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models', modelsAuth: 'bearer', defaults: [] },
  { id: 'xai', label: 'xAI (Grok)', group: 'Model labs', detail: 'Grok models',
    baseUrl: 'https://api.x.ai', keyEnv: 'ANTHROPIC_AUTH_TOKEN', keyRequired: true, keyPattern: /^xai-[A-Za-z0-9]{10,}$/, keyHint: 'xai-…',
    keyUrl: 'https://console.x.ai', modelsUrl: 'https://api.x.ai/v1/models', modelsAuth: 'bearer', defaults: [] },

  { id: 'ollama', label: 'Ollama (local)', group: 'Local', detail: 'Models running on this machine, no key, offline',
    baseUrl: 'http://localhost:11434', editableUrl: true, keyEnv: 'ANTHROPIC_AUTH_TOKEN', keyRequired: false, dummyToken: 'ollama',
    modelsUrl: '{base}/api/tags', modelsAuth: 'none', defaults: [] },
  { id: 'lmstudio', label: 'LM Studio (local)', group: 'Local', detail: 'Models served by LM Studio on this machine',
    baseUrl: 'http://localhost:1234', editableUrl: true, keyEnv: 'ANTHROPIC_AUTH_TOKEN', keyRequired: false, dummyToken: 'lmstudio',
    modelsUrl: '{base}/v1/models', modelsAuth: 'none', defaults: [] },

  { id: 'custom', label: 'Custom endpoint (LiteLLM, vLLM, any proxy)', group: 'Custom', detail: 'Any Anthropic Messages-compatible URL; LiteLLM also bridges OpenAI, Gemini, Groq, Mistral…',
    baseUrl: '', editableUrl: true, keyEnv: 'ANTHROPIC_AUTH_TOKEN', keyRequired: false, dummyToken: 'none',
    modelsUrl: '{base}/v1/models', modelsAuth: 'bearer', defaults: [] },
]

export const DEFAULT_PROVIDER = 'mangaba-router'

export function getProvider(id?: string): ProviderDef {
  return PROVIDERS.find((p) => p.id === id) || PROVIDERS[0]
}

/** Raiz do endpoint: sem barra final e sem /v1 (o Claude Code acrescenta /v1/messages). */
export function normalizeBase(url: string): string {
  return (url || '').trim().replace(/\/+$/, '').replace(/\/v1$/, '')
}

export interface ProviderState { baseUrl?: string; model?: string; fields?: Partial<Record<FieldKey, string>> }

export function effectiveBase(p: ProviderDef, s: ProviderState = {}): string {
  return normalizeBase(s.baseUrl || p.baseUrl || '')
}

/** O que falta para o provedor funcionar (vazio = pronto). */
export function missingSetup(p: ProviderDef, s: ProviderState, key: string): string[] {
  const out: string[] = []
  if (p.keyRequired && !key) out.push('key')
  if (!p.native && !effectiveBase(p, s)) out.push('endpoint')
  for (const f of p.fields || []) if (f.required && !(s.fields?.[f.key] || f.default)) out.push(f.key)
  if (!(s.model || p.defaults[0])) out.push('model')
  return out
}

/** Variáveis de ambiente do Claude Code para este provedor. */
export function providerEnv(p: ProviderDef, s: ProviderState, key: string, model: string): Record<string, string> {
  const env: Record<string, string> = { ...(p.env || {}) }
  for (const f of p.fields || []) {
    const v = (s.fields?.[f.key] || f.default || '').trim()
    if (v) env[f.env] = v
  }
  if (p.native) {
    if (p.keyEnv && key) env[p.keyEnv] = key
    return env
  }
  env.ANTHROPIC_BASE_URL = effectiveBase(p, s)
  env.ANTHROPIC_AUTH_TOKEN = key || p.dummyToken || 'none'
  for (const k of ['ANTHROPIC_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'ANTHROPIC_SMALL_FAST_MODEL']) env[k] = model
  return env
}

/** Requisição da lista de modelos (null = provedor sem lista ao vivo). */
export function modelsRequest(p: ProviderDef, s: ProviderState, key: string): { url: string; headers: Record<string, string> } | null {
  if (!p.modelsUrl) return null
  const base = effectiveBase(p, s)
  if (p.modelsUrl.includes('{base}') && !base) return null
  const url = p.modelsUrl.replace('{base}', base)
  const headers: Record<string, string> = {}
  if (p.modelsAuth === 'bearer' && key) headers.Authorization = `Bearer ${key}`
  if (p.modelsAuth === 'x-api-key' && key) { headers['x-api-key'] = key; headers['anthropic-version'] = '2023-06-01' }
  return { url, headers }
}

/** Aceita {data:[{id}]}, {models:[{name|model|id}]} e listas simples. */
export function parseModelList(json: unknown): string[] {
  const j = json as { data?: unknown[]; models?: unknown[] } | unknown[]
  const arr = Array.isArray(j) ? j : (j?.data ?? j?.models ?? [])
  const ids = (arr as Array<string | { id?: string; name?: string; model?: string }>).map((m) =>
    typeof m === 'string' ? m : m?.id || m?.model || m?.name || '').filter(Boolean)
  // Variantes de lote/infra não servem para chat interativo.
  return [...new Set(ids)].filter((id) => !/[:-](batch|tee)$/.test(id))
}

/** Rótulos dos grupos, na ordem de exibição. */
export const PROVIDER_GROUPS: ProviderDef['group'][] = ['Mangaba', 'Anthropic & clouds', 'Gateways', 'Model labs', 'Local', 'Custom']
