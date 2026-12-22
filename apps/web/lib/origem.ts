/**
 * De onde veio quem se cadastra, escreve ou compra aqui (22/12/2026).
 *
 * Guarda só no navegador da pessoa o canal da primeira visita (90 dias) e, na
 * hora da conversão, avisa o hub da Hack Tech Farm, que mostra tudo na aba
 * "Origem" do dashboard. Vai o canal, a página de entrada e o tipo da
 * conversão. Nome, e-mail e o resto da URL não saem daqui.
 *
 * Mesmo arquivo nos sites da HTF; quem recebe é api/entrada-app.js, no hub.
 */
const APP = "second-soul";
const DOMINIO = "secondsoul.com.br";
const HUB = "https://hacktechfarm.com.br/api/entrada-app";
const CHAVE = "htf_origem_app";
const VALIDADE_MS = 90 * 24 * 60 * 60 * 1000;

type Tipo = "cadastro" | "lista" | "compra";
interface Origem { origem: string; peca: string }
interface Guardada extends Origem { em: number }

/** Volta do pagamento ou do login com Google não é origem de ninguém. */
const PASSAGEM = /(^|\.)(stripe\.com|accounts\.google\.com)$/;
/** Os apps de rede social abrem o link por dentro e muitas vezes escondem de onde veio. */
const NAVEGADOR_INTERNO: [RegExp, string][] = [
  [/Instagram/, "instagram"], [/LinkedInApp/, "linkedin"], [/TwitterAndroid|Twitter for/, "x"],
  [/FBAN|FBAV|FB_IAB/, "facebook"], [/WhatsApp/, "whatsapp"], [/musical_ly|BytedanceWebview/, "tiktok"],
];

const corta = (s: string | null) => String(s || "").slice(0, 120);

function dominioDe(endereco: string): string {
  try { return new URL(endereco).hostname.replace(/^www\./, ""); } catch { return ""; }
}

/** Origem desta chegada, ou null se a pessoa só está andando dentro do site. */
export function lerOrigem(href: string, referrer: string, ua: string = ""): Origem | null {
  const url = new URL(href);
  const p = url.searchParams;
  const fonte = p.get("utm_source");
  if (fonte) {
    return {
      origem: corta([fonte, p.get("utm_medium") || "-", p.get("utm_campaign") || "-"].join("/")),
      peca: corta(p.get("utm_content") || url.pathname),
    };
  }
  const peca = corta(url.pathname);
  const ref = dominioDe(referrer);
  if (ref === url.hostname.replace(/^www\./, "") || PASSAGEM.test(ref)) return null;
  if (ref) return { origem: corta(`ref/${ref}`), peca };
  const app = NAVEGADOR_INTERNO.find(([re]) => re.test(ua));
  if (app) return { origem: `${app[1]}/app/-`, peca };
  if (p.get("igsh") || p.get("igshid")) return { origem: "instagram/link/-", peca };
  if (p.get("gclid")) return { origem: "google/cpc/-", peca };
  if (p.get("fbclid")) return { origem: "facebook/link/-", peca };
  return { origem: "direto", peca };
}

/** Guarda a primeira origem. "Direto" dá lugar ao primeiro canal de verdade. */
export function capturarOrigem(): Guardada | null {
  if (typeof window === "undefined") return null;
  try {
    const salva = JSON.parse(window.localStorage.getItem(CHAVE) || "null") as Guardada | null;
    const vale = salva && Date.now() - salva.em < VALIDADE_MS ? salva : null;
    if (vale && vale.origem !== "direto") return vale;
    const lida = lerOrigem(window.location.href, document.referrer, navigator.userAgent);
    if (!lida || (vale && lida.origem === "direto")) return vale;
    const nova = { ...lida, em: Date.now() };
    window.localStorage.setItem(CHAVE, JSON.stringify(nova));
    return nova;
  } catch {
    return null; // navegador sem localStorage: segue sem origem
  }
}

/** Avisa o hub de uma conversão. Nunca atrapalha a tela; fora do domínio real, não faz nada. */
export function registrarEntrada(tipo: Tipo): void {
  try {
    if (typeof window === "undefined") return;
    const host = window.location.hostname;
    if (host !== DOMINIO && !host.endsWith(`.${DOMINIO}`)) return;
    const o = capturarOrigem();
    void fetch(HUB, {
      method: "POST",
      keepalive: true, // termina mesmo se a página mudar logo em seguida
      credentials: "omit",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app: APP, tipo, origem: o?.origem || "desconhecida", peca: o?.peca || "-" }),
    }).catch(() => {});
  } catch {
    /* o registro nunca pode impedir a conversão */
  }
}
