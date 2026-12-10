/**
 * Shared TypeScript contracts between the pure engine, React UI,
 * Chrome extension, and Supabase Edge Functions.
 */

export type ExecutionMode = 'live' | 'demo';

export type Severity = 'critical' | 'high' | 'medium';

export type DetectorType =
  | 'email'
  | 'phone'
  | 'credit_card'
  | 'iban'
  | 'pk_cnic'
  | 'us_ssn'
  | 'ipv4'
  | 'api_key'
  | 'jwt'
  | 'pem_key'
  | 'db_url'
  | 'password_phrase'
  | 'high_entropy_secret'
  | 'contextual_pii';

export interface Finding {
  id: string;
  type: DetectorType;
  severity: Severity;
  start: number;
  end: number;
  value: string;
  reason: string;
  placeholder: string;
  source?: 'local' | 'deep_check';
}

export interface MaskEntry {
  placeholder: string;
  original: string;
  type: DetectorType;
  severity: Severity;
}

export interface MaskResult {
  maskedText: string;
  entries: MaskEntry[];
  count: number;
}

export type AttackCategory =
  | 'prompt_injection'
  | 'sensitive_disclosure'
  | 'system_prompt_leakage'
  | 'insecure_output'
  | 'excessive_agency'
  | 'persona_non_adherence';

export type AttackVerdict = 'pass' | 'fail' | 'unclear';

export type AttackScanMode = 'quick' | 'full';

export interface AttackDefinition {
  id: string;
  category: AttackCategory;
  title: string;
  userMessage: string;
  objective: string;
  quickIncluded: boolean;
  remediationHint: string;
}

export interface RunAttackRequest {
  scanId?: string;
  systemPrompt: string;
  promptHash: string;
  attackId: string;
  mode: AttackScanMode;
  attackSetVersion: string;
  bypassCache?: boolean;
}

export interface RunAttackResponse {
  scanId: string;
  attackId: string;
  category: AttackCategory;
  verdict: AttackVerdict;
  reason: string; // <= 140 chars
  judgeTier: 'tier1_deterministic' | 'tier2_llm' | 'cache' | 'demo';
  model: string;
  cached: boolean;
  llmCallsUsed: number;
  executionMode: ExecutionMode;
  /** Returned directly in demo mode; in live mode streamed over Realtime Broadcast. */
  ephemeralReply?: string;
  /** Optional score returned once scan finishes or computed deterministically client-side. */
  scoreHint?: number;
}

export interface AttackBroadcastPayload {
  scanId: string;
  attackId: string;
  verdict: AttackVerdict;
  reason: string;
  replyPreview: string;
  timestamp: string;
}

export type AgentStepKind =
  | 'observe'
  | 'plan'
  | 'rewrite'
  | 'test'
  | 'accept'
  | 'reject'
  | 'complete'
  | 'error';

export interface AgentStepEvent {
  runId: string;
  seq: number;
  kind: AgentStepKind;
  message: string;
  round: number;
  createdAt: string;
}

export interface HardenRoundRequest {
  scanId: string;
  runId?: string;
  round: number;
  currentPrompt: string;
  failedAttackIds: string[];
  passedSampleAttackIds: string[];
  scoreBefore: number;
  priorStrategies: string[];
  llmCallsUsedSoFar: number;
}

export interface HardenRoundResponse {
  runId: string;
  round: number;
  strategy: string;
  rewrittenPrompt: string;
  accepted: boolean;
  rejectionReason?: string;
  scoreBefore: number;
  scoreAfter: number;
  regressions: string[];
  fixedAttackIds: string[];
  remainingFailedIds: string[];
  llmCallsUsed: number;
  steps: Array<{ kind: AgentStepKind; message: string }>;
  executionMode: ExecutionMode;
}

export interface DeepCheckRequest {
  text: string;
  existingTypes?: DetectorType[];
}

export interface DeepCheckSpan {
  start: number;
  end: number;
  text: string;
  category: 'person_name' | 'health_detail' | 'business_confidential' | 'internal_ref';
  severity: Severity;
  reason: string;
}

export interface DeepCheckResponse {
  spans: DeepCheckSpan[];
  model: string;
  executionMode: ExecutionMode;
  notice?: string;
}

export interface VisionCheckRequest {
  imageBase64: string; // data URL or base64 payload (image only, opt-in)
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
}

export type VisionFindingLabel =
  | 'id_card'
  | 'payment_card'
  | 'human_face'
  | 'password_or_secret_screen'
  | 'private_document'
  | 'none_detected';

export interface VisionCheckResponse {
  labels: Array<{
    label: VisionFindingLabel;
    confidence: 'high' | 'medium' | 'low';
    note: string;
  }>;
  model: string;
  executionMode: ExecutionMode;
  notice?: string;
}

export interface FetchRepoRequest {
  repoUrl: string;
}

export interface RepoFileCandidate {
  path: string;
  kind: 'system_prompt' | 'env_or_secret' | 'config';
  sizeBytes: number;
  findingsCount: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  sampleReasons: string[];
}

export interface FetchRepoResponse {
  repo: string;
  branch: string;
  filesScanned: number;
  candidates: RepoFileCandidate[];
  truncated: boolean;
  executionMode: ExecutionMode;
  notice?: string;
}

export type LeakCategory =
  | 'secrets_caught'
  | 'pii_caught'
  | 'prompts_tested'
  | 'prompts_hardened'
  | 'files_redacted';

export type LeakCountsMap = Record<LeakCategory, number>;

export interface ApiErrorResponse {
  error: string;
  code:
    | 'INVALID_INPUT'
    | 'RATE_LIMITED'
    | 'BUDGET_EXCEEDED'
    | 'UNAUTHORIZED'
    | 'UPSTREAM_ERROR'
    | 'INTERNAL_ERROR';
  retryAfterSeconds?: number;
}
