import { registrarEntrada } from "./origem";

export type PreviewItem = {
  role: string | null;
  source: string;
  content: string;
  pii_scrubbed: boolean;
  classification: string;
};

export type ImportResult = {
  status: string;
  platform: string;
  file: string;
  raw_count: number;
  clean_count: number;
  scrubbed_count: number;
  by_role: Record<string, number>;
  preview: PreviewItem[];
};

export type JobStatus = {
  id: string;
  status: "queued" | "running" | "done" | "error";
  stage: string | null;
  stage_info: Record<string, unknown>;
  file: string;
  result: ImportResult | null;
  error: string | null;
};

export type Stage = { key: string; label: string };

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8010";

async function fail(res: Response, fallback: string): Promise<never> {
  let detail = fallback;
  try {
    const body = await res.json();
    if (body?.detail) detail = body.detail;
  } catch {
    /* mantém a mensagem padrão */
  }
  throw new Error(detail);
}

export async function fetchStages(): Promise<Stage[]> {
  const res = await fetch(`${API}/api/v1/import/stages`);
  if (!res.ok) return [];
  return (await res.json()).stages ?? [];
}

/** Cria a essência. Se logado, nasce vinculada à conta (dono). */
export async function newSession(): Promise<string> {
  const res = await fetch(`${API}/api/v1/session/new`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) await fail(res, "Não foi possível iniciar.");
  return (await res.json()).job_id;
}

/** Envia o arquivo; responde na hora com o id da tarefa. */
export async function startImport(
  file: File,
  piiLevel: string,
  jobId?: string
): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  form.append("pii_level", piiLevel);
  if (jobId) form.append("job_id", jobId);

  const res = await fetch(`${API}/api/v1/import/upload`, {
    method: "POST",
    headers: authHeaders(),
    body: form,
  });
  if (!res.ok) await fail(res, "Não foi possível enviar esse arquivo.");
  return (await res.json()).job_id;
}

export async function getStatus(jobId: string): Promise<JobStatus> {
  const res = await fetch(`${API}/api/v1/import/status/${jobId}`, {
    headers: authHeaders(),
  });
  if (!res.ok) await fail(res, "Perdemos o acompanhamento dessa importação.");
  return res.json();
}

/** Acompanha até terminar, avisando a cada mudança de etapa. */
export async function pollUntilDone(
  jobId: string,
  onStage: (s: JobStatus) => void,
  intervalMs = 700,
  timeoutMs = 15 * 60 * 1000
): Promise<ImportResult> {
  const started = Date.now();
  for (;;) {
    const s = await getStatus(jobId);
    onStage(s);
    if (s.status === "done" && s.result) return s.result;
    if (s.status === "error") throw new Error(s.error ?? "Falha ao processar.");
    if (Date.now() - started > timeoutMs) {
      throw new Error("A importação demorou mais que o esperado.");
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}


/* ---------- extração no navegador ---------- */

/**
 * O export do ChatGPT traz TUDO: imagens geradas, áudios, anexos — centenas de
 * MB que o pipeline descarta. Só os conversations*.json interessam.
 *
 * Extraímos no próprio navegador e enviamos apenas o essencial. Um export de
 * 315 MB vira poucos MB: o envio deixa de estourar tempo e de gastar a internet
 * de quem está do outro lado.
 */
export async function extractConversations(
  file: File,
  onProgress?: (msg: string) => void
): Promise<File> {
  if (!file.name.toLowerCase().endsWith(".zip")) return file;

  const JSZip = (await import("jszip")).default;
  onProgress?.("Abrindo o arquivo…");
  const zip = await JSZip.loadAsync(file);

  const wanted = Object.keys(zip.files).filter(
    (n) => /conversations.*\.json$/i.test(n) && !zip.files[n].dir
  );
  if (wanted.length === 0) return file; // deixa a API diagnosticar

  onProgress?.("Separando as conversas…");
  const out = new JSZip();
  for (const name of wanted) {
    const content = await zip.files[name].async("uint8array");
    out.file(name.split("/").pop() || name, content);
  }

  onProgress?.("Preparando o envio…");
  const blob = await out.generateAsync({
    type: "blob",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });
  return new File([blob], "conversas.zip", { type: "application/zip" });
}

/* ---------- separação de vozes ---------- */

export type Theme = { term: string; messages: number };
export type VoicePreview = {
  total: number;
  kept: number;
  threshold: number;
  grid: Record<string, number>;
  samples: string[];
  borderline: string[];
};

export async function fetchThemes(jobId: string): Promise<Theme[]> {
  const res = await fetch(`${API}/api/v1/voices/themes/${jobId}`, {
    headers: authHeaders(),
  });
  if (!res.ok) await fail(res, "Não conseguimos analisar o acervo.");
  return (await res.json()).themes ?? [];
}

export async function previewVoice(
  jobId: string,
  terms: string[],
  threshold: number
): Promise<VoicePreview> {
  const res = await fetch(`${API}/api/v1/voices/preview`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ job_id: jobId, terms, threshold }),
  });
  if (!res.ok) await fail(res, "Não foi possível filtrar com esses termos.");
  return res.json();
}

export async function saveVoice(
  jobId: string,
  terms: string[],
  threshold: number,
  personName: string
): Promise<number> {
  const res = await fetch(`${API}/api/v1/voices/save`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      job_id: jobId,
      terms,
      threshold,
      person_name: personName,
    }),
  });
  if (!res.ok) await fail(res, "Não foi possível guardar a essência.");
  return (await res.json()).saved;
}

/* ---------- perfil ---------- */

export type ProfileField = {
  key: string;
  label: string;
  kind: string;
  prompt: string;
};

export async function fetchProfileFields(): Promise<ProfileField[]> {
  const res = await fetch(`${API}/api/v1/profile/fields`);
  if (!res.ok) return [];
  return (await res.json()).fields ?? [];
}

export async function fetchProfile(
  jobId: string
): Promise<{ name: string; fields: Record<string, string> } | null> {
  const res = await fetch(`${API}/api/v1/profile/${jobId}`, {
    headers: authHeaders(),
  });
  if (res.status === 404) return null; // ainda não preenchido
  if (!res.ok) return null;
  return res.json();
}

export async function saveProfile(
  jobId: string,
  name: string,
  fields: Record<string, string>
): Promise<number> {
  const res = await fetch(`${API}/api/v1/profile/${jobId}`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ name, fields }),
  });
  if (!res.ok) await fail(res, "Não foi possível salvar o perfil.");
  return (await res.json()).filled_fields;
}

/* ---------- conversar com a essência ---------- */

/** Inicia o checkout do Stripe para um plano e redireciona para o pagamento. */
export async function startCheckout(
  plan: "premium_month" | "premium_year" | "heranca"
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(`${API}/api/v1/billing/checkout`, {
      method: "POST",
      headers: authHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({ plan }),
    });
  } catch {
    // erro de rede/CORS: o navegador só diz "Failed to fetch"
    throw new Error("Sem conexão com o pagamento agora. Verifique a internet e tente de novo.");
  }
  if (!res.ok) await fail(res, "Não foi possível iniciar o pagamento.");
  const data = (await res.json()) as { url: string };
  window.location.href = data.url;
}

/** Entra na lista de espera da landing. Idempotente por e-mail. */
export async function joinWaitlist(
  email: string,
  planInterest = "",
  name = ""
): Promise<{ joined: boolean; already: boolean }> {
  const res = await fetch(`${API}/api/v1/waitlist`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, plan_interest: planInterest, name, source: "lp" }),
  });
  if (!res.ok) await fail(res, "Não foi possível entrar na lista.");
  const r = (await res.json()) as { joined: boolean; already: boolean };
  if (!r.already) registrarEntrada("lista");
  return r;
}

/** Transcreve a fala de uma pergunta (voz → texto). Não guarda o áudio. */
export async function transcribeVoice(blob: Blob): Promise<string> {
  const form = new FormData();
  form.append("file", blob, "pergunta.webm");
  const res = await fetch(`${API}/api/v1/twin/transcribe`, {
    method: "POST",
    body: form,
  });
  if (!res.ok) await fail(res, "Não consegui transcrever a fala.");
  return (await res.json()).text ?? "";
}

/* ---------------- voz do gêmeo (ElevenLabs) ---------------- */

/** A essência tem voz própria (clonada)? Público — a conversa consulta. */
export async function voiceStatus(jobId: string): Promise<boolean> {
  try {
    const res = await fetch(`${API}/api/v1/twin/voice/${jobId}/status`);
    if (!res.ok) return false;
    return Boolean((await res.json()).has_voice);
  } catch {
    return false;
  }
}

/** Texto -> áudio na voz clonada do dono. Devolve o MP3 como Blob. */
export async function speakCloned(jobId: string, text: string): Promise<Blob> {
  const res = await fetch(`${API}/api/v1/twin/speak`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ job_id: jobId, text }),
  });
  if (!res.ok) await fail(res, "Não consegui falar na voz da essência.");
  return res.blob();
}

/** O dono envia amostras da própria voz; criamos a voz clonada. */
export async function cloneVoice(
  jobId: string,
  clips: Blob[],
  consent: boolean
): Promise<void> {
  const form = new FormData();
  form.append("consent", consent ? "true" : "false");
  clips.forEach((b, i) => form.append("files", b, `voz-${i}.webm`));
  const res = await fetch(`${API}/api/v1/twin/voice/${jobId}/clone`, {
    method: "POST",
    headers: authHeaders(),
    body: form,
  });
  if (!res.ok) await fail(res, "Não foi possível clonar a voz.");
}

/** Remove a voz clonada da essência (só o dono). */
export async function voiceDelete(jobId: string): Promise<void> {
  const res = await fetch(`${API}/api/v1/twin/voice/${jobId}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) await fail(res, "Não foi possível remover a voz.");
}

export type TwinReady = {
  status: "missing" | "building" | "ready" | "error";
  backend?: string;
  person?: string;
  memories?: number;
  detail?: string;
};

export async function twinReady(jobId: string): Promise<TwinReady> {
  const res = await fetch(`${API}/api/v1/twin/ready/${jobId}`);
  if (!res.ok) return { status: "missing" };
  return res.json();
}

export type TwinReply = {
  message: string;
  grounded_on: number;
  model: string;
};

export async function twinTalk(
  jobId: string,
  message: string
): Promise<TwinReply> {
  const res = await fetch(`${API}/api/v1/twin/talk`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ job_id: jobId, message }),
  });
  if (!res.ok) await fail(res, "A essência não conseguiu responder agora.");
  return res.json();
}

/* ---------- retomar pelo link ---------- */

export type SessionState = {
  found: boolean;
  job_id: string;
  step: number;
  has_acervo: boolean;
  has_essencia: boolean;
  has_perfil: boolean;
  twin_ready: boolean;
  person_name: string;
  memories: number;
  acervo: number;
  essencia: number;
};

export async function fetchSession(jobId: string): Promise<SessionState> {
  const res = await fetch(`${API}/api/v1/session/${jobId}`);
  if (!res.ok) await fail(res, "Não encontramos essa essência.");
  return res.json();
}

/* ---------- acervo: novas memórias ---------- */

export type Piece = {
  id: string;
  kind: "texto" | "imagem" | "audio" | "video";
  title: string;
  narration: string;
  genre?: "vivido" | "ficcao";
  file?: string;
  added_at: number;
};

/** genre: "vivido" (aconteceu) ou "ficcao" (texto/conto que escreveu). */
export type Genre = "vivido" | "ficcao";

export async function addTextMemory(
  jobId: string,
  title: string,
  content: string,
  genre: Genre = "vivido"
): Promise<{ words: number; title: string }> {
  const res = await fetch(`${API}/api/v1/memories/${jobId}/text`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ title, content, genre }),
  });
  if (!res.ok) await fail(res, "Não foi possível guardar essa memória.");
  return res.json();
}

/** voices: "solo" (só o dono fala -> molda a persona) ou "outros" (tem mais
 * gente na gravação -> entra como lembrança do episódio, não como o jeito de
 * falar do dono). media: dica do gravador ("audio" | "video"), já que o webm
 * não distingue os dois. */
export type Voices = "solo" | "outros";

export async function addFileMemory(
  jobId: string,
  file: File,
  title: string,
  narration: string,
  genre: Genre = "vivido",
  voices: Voices = "solo",
  media: "" | "audio" | "video" = ""
): Promise<{ kind: string; title: string; transcript?: string }> {
  const form = new FormData();
  form.append("file", file);
  form.append("title", title);
  form.append("narration", narration);
  form.append("genre", genre);
  form.append("voices", voices);
  form.append("media", media);
  const res = await fetch(`${API}/api/v1/memories/${jobId}/upload`, {
    method: "POST",
    headers: authHeaders(),
    body: form,
  });
  if (!res.ok) await fail(res, "Não foi possível guardar esse arquivo.");
  return res.json();
}

export function pieceImageUrl(jobId: string, pieceId: string): string {
  return `${API}/api/v1/memories/${jobId}/piece/${pieceId}`;
}

export async function fetchPieces(jobId: string): Promise<Piece[]> {
  const res = await fetch(`${API}/api/v1/memories/${jobId}`);
  if (!res.ok) return [];
  return (await res.json()).pieces ?? [];
}

export type MemoryItem = {
  id: string;
  kind: "texto" | "imagem" | "audio" | "video";
  title: string;
  content: string; // texto completo (não o resumo)
  genre: Genre;
  has_image: boolean;
};

/** Memória completa para revisão — o texto inteiro, não os 160 caracteres. */
export async function getMemoryItem(
  jobId: string,
  pieceId: string
): Promise<MemoryItem> {
  const res = await fetch(`${API}/api/v1/memories/${jobId}/item/${pieceId}`);
  if (!res.ok) await fail(res, "Não foi possível abrir essa memória.");
  return res.json();
}

/** Corrige título, conteúdo e/ou tipo. Campos undefined são mantidos. */
export async function editMemory(
  jobId: string,
  pieceId: string,
  title: string,
  content?: string,
  genre?: Genre
): Promise<void> {
  const body: { title: string; content?: string; genre?: Genre } = { title };
  if (content !== undefined) body.content = content;
  if (genre !== undefined) body.genre = genre;
  const res = await fetch(`${API}/api/v1/memories/${jobId}/item/${pieceId}`, {
    method: "PATCH",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
  });
  if (!res.ok) await fail(res, "Não foi possível salvar a correção.");
}

export async function deleteMemory(jobId: string, pieceId: string): Promise<void> {
  const res = await fetch(`${API}/api/v1/memories/${jobId}/item/${pieceId}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) await fail(res, "Não foi possível excluir essa memória.");
}

/* ---------- consentimento e direitos ---------- */

export async function getConsent(jobId: string): Promise<boolean> {
  try {
    const res = await fetch(`${API}/api/v1/session/${jobId}/consent`, {
      headers: authHeaders(),
    });
    if (!res.ok) return false;
    return (await res.json()).accepted === true;
  } catch {
    return false;
  }
}

/** Consentimento granular (LGPD): os três são obrigatórios. */
export async function acceptConsent(jobId: string): Promise<void> {
  const res = await fetch(`${API}/api/v1/session/${jobId}/consent`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      sensitive: true,
      international: true,
      ai: true,
      version: "2.0",
    }),
  });
  if (!res.ok) await fail(res, "Não foi possível registrar o consentimento.");
}

/**
 * Baixa o acervo inteiro (.zip). A rota exige o token do dono, e um <a href>
 * não carrega o header Authorization — por isso baixa via fetch e dispara o
 * download pelo próprio navegador.
 */
export async function downloadExport(jobId: string): Promise<void> {
  const res = await fetch(`${API}/api/v1/session/${jobId}/export`, {
    headers: authHeaders(),
  });
  if (!res.ok) await fail(res, "Não foi possível exportar os dados.");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `second-soul-${jobId}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function deleteSession(jobId: string): Promise<void> {
  const res = await fetch(
    `${API}/api/v1/session/${jobId}?confirm=APAGAR`,
    { method: "DELETE", headers: authHeaders() }
  );
  if (!res.ok) await fail(res, "Não foi possível apagar.");
}

/* ---------- e-mail de recuperação ---------- */

export async function setRecoveryEmail(
  jobId: string,
  email: string
): Promise<void> {
  const res = await fetch(`${API}/api/v1/session/${jobId}/email`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ email }),
  });
  if (!res.ok) await fail(res, "Não foi possível guardar o e-mail.");
}

export async function getRecoveryEmail(jobId: string): Promise<string> {
  try {
    const res = await fetch(`${API}/api/v1/session/${jobId}/email`, {
      headers: authHeaders(),
    });
    if (!res.ok) return "";
    return (await res.json()).email || "";
  } catch {
    return "";
  }
}

/* ======================================================================
   CONTAS E ACESSO (etapa 2) — token guardado no navegador + chamadas
   autenticadas. O token é um JWT; viaja no header Authorization.
   ====================================================================== */

const TOKEN_KEY = "ss_token";

export function getToken(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    /* modo privado / storage bloqueado: segue sem persistir */
  }
}

export function clearToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignora */
  }
}

function authHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const t = getToken();
  return t ? { ...extra, Authorization: `Bearer ${t}` } : extra;
}

export type Account = {
  account_id: string;
  email: string;
  name: string;
  is_admin: boolean;
  plan: string;        // "" | premium | heranca
  plan_status: string; // "" | active | past_due | canceled
};

export type TokenResponse = Account & { token: string };

export type MyArchive = {
  job_id: string;
  role: string;
  status: string;
  can_reinvite: boolean;
  person_name: string;
  twin_ready: boolean;
  memories: number;
  updated_at: string | null;
};

export type AdminLink = {
  account_id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  can_reinvite: boolean;
};

export type AdminArchive = {
  job_id: string;
  person_name: string;
  step: number;
  twin_ready: boolean;
  owner_email: string;
  links: AdminLink[];
};

/** O e-mail já tem conta: o certo é entrar, não cadastrar de novo. */
export class EmailTakenError extends Error {}

export async function register(
  email: string,
  password: string,
  name: string
): Promise<TokenResponse> {
  const res = await fetch(`${API}/api/v1/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, name }),
  });
  if (res.status === 409) {
    throw new EmailTakenError("Esse e-mail já tem conta. Digite a sua senha para entrar.");
  }
  if (!res.ok) await fail(res, "Não foi possível criar a conta.");
  const data = (await res.json()) as TokenResponse;
  setToken(data.token);
  registrarEntrada("cadastro");
  return data;
}

export async function login(email: string, password: string): Promise<TokenResponse> {
  const res = await fetch(`${API}/api/v1/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  if (!res.ok) await fail(res, "E-mail ou senha incorretos.");
  const data = (await res.json()) as TokenResponse;
  setToken(data.token);
  return data;
}

/** Quem é o portador do token? null se não estiver logado / token inválido. */
export async function me(): Promise<Account | null> {
  if (!getToken()) return null;
  try {
    const res = await fetch(`${API}/api/v1/auth/me`, { headers: authHeaders() });
    if (!res.ok) {
      if (res.status === 401) clearToken();
      return null;
    }
    return (await res.json()) as Account;
  } catch {
    return null;
  }
}

export async function myArchives(): Promise<MyArchive[]> {
  const res = await fetch(`${API}/api/v1/auth/me/archives`, { headers: authHeaders() });
  if (!res.ok) await fail(res, "Não foi possível carregar seus acervos.");
  return (await res.json()) as MyArchive[];
}

/* ---------- admin ---------- */

export async function adminArchives(): Promise<AdminArchive[]> {
  const res = await fetch(`${API}/api/v1/admin/archives`, { headers: authHeaders() });
  if (!res.ok) await fail(res, "Não foi possível carregar os acervos.");
  return (await res.json()) as AdminArchive[];
}

export async function adminAssign(
  jobId: string,
  email: string,
  role = "owner"
): Promise<AdminLink> {
  const res = await fetch(`${API}/api/v1/admin/link`, {
    method: "POST",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ job_id: jobId, email, role }),
  });
  if (!res.ok) await fail(res, "Não foi possível atribuir o dono.");
  return (await res.json()) as AdminLink;
}

export async function adminUnlink(jobId: string, email: string): Promise<void> {
  const res = await fetch(`${API}/api/v1/admin/link`, {
    method: "DELETE",
    headers: authHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ job_id: jobId, email }),
  });
  if (!res.ok) await fail(res, "Não foi possível remover o vínculo.");
}

/** Exclui um acervo (volume + vínculos). Irreversível. */
export async function adminDeleteArchive(jobId: string): Promise<void> {
  const res = await fetch(`${API}/api/v1/admin/archive/${jobId}`, {
    method: "DELETE",
    headers: authHeaders(),
  });
  if (!res.ok) await fail(res, "Não foi possível excluir o acervo.");
}

/** Remove todos os acervos vazios (passo 1) e sem vínculo. */
export async function adminCleanupEmpty(): Promise<{ removed: number }> {
  const res = await fetch(`${API}/api/v1/admin/cleanup-empty`, {
    method: "POST",
    headers: authHeaders(),
  });
  if (!res.ok) await fail(res, "Não foi possível limpar os vazios.");
  return (await res.json()) as { removed: number };
}
