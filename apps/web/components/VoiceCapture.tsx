"use client";

import { useEffect, useRef, useState } from "react";
import { voiceStatus, cloneVoice, voiceDelete } from "@/lib/api";

// Captura a voz do dono (~1 min) e cria a voz clonada do gêmeo.
// Fica no fim do wizard: a essência já está pronta, agora ela ganha voz.
export default function VoiceCapture({ jobId }: { jobId: string }) {
  const [ready, setReady] = useState<boolean | null>(null); // já tem voz?
  const [recording, setRecording] = useState(false);
  const [clips, setClips] = useState<Blob[]>([]);
  const [seconds, setSeconds] = useState(0);
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedRef = useRef(0);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    voiceStatus(jobId).then(setReady);
  }, [jobId]);

  async function start() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        if (blob.size > 0) setClips((c) => [...c, blob]);
      };
      recRef.current = rec;
      rec.start();
      startedRef.current = Date.now();
      setRecording(true);
      tickRef.current = setInterval(() => {
        setSeconds(Math.round((Date.now() - startedRef.current) / 1000));
      }, 500);
    } catch {
      setError("Não consegui acessar o microfone. Autorize o microfone e tente de novo.");
    }
  }

  function stop() {
    recRef.current?.stop();
    setRecording(false);
    if (tickRef.current) clearInterval(tickRef.current);
  }

  async function criar() {
    if (!consent || clips.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    try {
      await cloneVoice(jobId, clips, consent);
      setReady(true);
      setClips([]);
      setSeconds(0);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível criar a voz.");
    } finally {
      setBusy(false);
    }
  }

  async function remover() {
    if (!window.confirm("Remover a voz da essência? Você pode gravar outra depois.")) return;
    setBusy(true);
    try {
      await voiceDelete(jobId);
      setReady(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível remover a voz.");
    } finally {
      setBusy(false);
    }
  }

  const recorded = clips.length;

  return (
    <div className="rounded-2xl border border-line bg-surface p-6">
      <h3 className="font-display text-xl text-ink">A voz do gêmeo</h3>

      {ready ? (
        <div className="mt-2">
          <p className="text-sm text-muted">
            Esta essência já fala na <b className="text-ink">sua voz</b>. Quem conversar com o
            gêmeo pode ouvi-lo na voz da pessoa.
          </p>
          <div className="mt-4 flex gap-3">
            <button
              onClick={() => setReady(false)}
              disabled={busy}
              className="rounded-full border border-line px-4 py-2 text-sm text-ink transition hover:border-soul disabled:opacity-50"
            >
              Regravar
            </button>
            <button
              onClick={remover}
              disabled={busy}
              className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:text-red-300 disabled:opacity-50"
            >
              Remover voz
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-2">
          <p className="text-sm text-muted">
            Grave cerca de <b className="text-ink">um minuto</b> da sua fala, num lugar silencioso.
            Fale no seu ritmo — conte uma lembrança, ou leia algo que goste. Quanto mais natural,
            melhor a voz fica.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            {!recording ? (
              <button
                onClick={start}
                disabled={busy}
                className="flex items-center gap-2 rounded-full bg-soul px-5 py-2.5 text-sm font-medium text-[#241703] transition hover:brightness-110 disabled:opacity-50"
              >
                <span className="h-2.5 w-2.5 rounded-full bg-[#241703]" />
                {recorded > 0 ? "Gravar mais" : "Gravar"}
              </button>
            ) : (
              <button
                onClick={stop}
                className="flex items-center gap-2 rounded-full border border-soul px-5 py-2.5 text-sm font-medium text-soul transition"
              >
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-soul" />
                Parar · {seconds}s
              </button>
            )}
            {recorded > 0 && !recording && (
              <span className="text-xs text-muted">
                {recorded} {recorded === 1 ? "trecho gravado" : "trechos gravados"}
              </span>
            )}
          </div>

          <label className="mt-5 flex items-start gap-3 text-sm text-muted">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-1 h-4 w-4 shrink-0 accent-[#E8B964]"
            />
            <span>
              Autorizo o Second Soul a criar uma voz digital a partir da minha, para o meu gêmeo
              falar. Minha voz é um dado meu — posso removê-la quando quiser.
            </span>
          </label>

          <button
            onClick={criar}
            disabled={!consent || recorded === 0 || busy || recording}
            className="mt-5 w-full rounded-xl bg-soul py-3 text-sm font-medium text-[#241703] transition hover:brightness-110 disabled:opacity-40"
          >
            {busy ? "Criando a sua voz…" : "Criar minha voz"}
          </button>
        </div>
      )}

      {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
    </div>
  );
}
