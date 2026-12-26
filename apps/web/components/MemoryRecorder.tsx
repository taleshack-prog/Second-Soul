"use client";

import { useEffect, useRef, useState } from "react";
import { addFileMemory, type Genre, type Voices } from "@/lib/api";

// Grava uma memória falada (áudio) ou em vídeo, dentro do app — sem precisar
// enviar arquivo. A fala é transcrita e passa a fazer parte da essência; a
// mídia fica guardada no acervo.
//
// Dois cuidados que moram aqui:
//  - VOICES ("solo" vs "outros"): quando o dono grava sozinho, aquilo molda o
//    jeito de falar do gêmeo. Quando tem mais gente junto, a gravação entra só
//    como lembrança do episódio — o gêmeo nunca adota a voz de terceiros.
//  - LIMITE de 25 MB: é o teto da transcrição. Vídeo pesa rápido, então
//    avisamos para gravar trechos curtos.
const MAX_MB = 25;

export default function MemoryRecorder({
  jobId,
  personName,
  onSaved,
}: {
  jobId: string;
  personName: string;
  onSaved?: () => void;
}) {
  const [media, setMedia] = useState<"audio" | "video">("audio");
  const [voices, setVoices] = useState<Voices>("solo");
  const [genre, setGenre] = useState<Genre>("vivido");
  const [title, setTitle] = useState("");

  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedRef = useRef(0);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const liveRef = useRef<HTMLVideoElement | null>(null); // prévia ao vivo (vídeo)

  // libera a URL de prévia quando troca/desmonta
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  function cleanupStream() {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (liveRef.current) liveRef.current.srcObject = null;
  }

  async function start() {
    setError(null);
    setMsg(null);
    discard();
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        media === "video" ? { audio: true, video: true } : { audio: true }
      );
      streamRef.current = stream;
      if (media === "video" && liveRef.current) {
        liveRef.current.srcObject = stream;
        liveRef.current.muted = true;
        await liveRef.current.play().catch(() => {});
      }
      const type = media === "video" ? "video/webm" : "audio/webm";
      const rec =
        typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type)
          ? new MediaRecorder(stream, { mimeType: type })
          : new MediaRecorder(stream);
      chunksRef.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const dur = (Date.now() - startedRef.current) / 1000;
        const b = new Blob(chunksRef.current, { type });
        cleanupStream();
        if (b.size > 0 && dur >= 1) {
          setBlob(b);
          setPreviewUrl(URL.createObjectURL(b));
        }
      };
      recRef.current = rec;
      rec.start();
      startedRef.current = Date.now();
      setSeconds(0);
      setRecording(true);
      tickRef.current = setInterval(() => {
        setSeconds(Math.round((Date.now() - startedRef.current) / 1000));
      }, 500);
    } catch {
      cleanupStream();
      setError(
        media === "video"
          ? "Não consegui acessar a câmera e o microfone. Autorize os dois e tente de novo."
          : "Não consegui acessar o microfone. Autorize o microfone e tente de novo."
      );
    }
  }

  function stop() {
    recRef.current?.stop();
    setRecording(false);
    if (tickRef.current) clearInterval(tickRef.current);
  }

  function discard() {
    setBlob(null);
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(null);
    setSeconds(0);
  }

  async function save() {
    if (!blob || busy) return;
    const mb = blob.size / (1024 * 1024);
    if (mb > MAX_MB) {
      setError(
        `A gravação ficou com ${mb.toFixed(0)} MB e o limite é ${MAX_MB} MB. ` +
          "Grave um trecho mais curto."
      );
      return;
    }
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      const ext = media === "video" ? "webm" : "webm";
      const file = new File([blob], `memoria-${Date.now()}.${ext}`, {
        type: blob.type || (media === "video" ? "video/webm" : "audio/webm"),
      });
      const r = await addFileMemory(
        jobId,
        file,
        title.trim() || (media === "video" ? "Memória em vídeo" : "Memória falada"),
        "",
        genre,
        voices,
        media
      );
      setMsg(
        r.transcript
          ? `Transcrito e guardado: ${r.title}.`
          : `Guardado: ${r.title}.`
      );
      discard();
      setTitle("");
      onSaved?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível guardar.");
    } finally {
      setBusy(false);
    }
  }

  const mb = blob ? blob.size / (1024 * 1024) : 0;

  return (
    <div className="space-y-5">
      {/* o que gravar */}
      <div>
        <p className="mb-2 text-sm text-muted">Gravar</p>
        <div className="flex gap-2">
          {(
            [
              ["audio", "Só áudio"],
              ["video", "Vídeo com áudio"],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              disabled={recording}
              onClick={() => {
                setMedia(m);
                discard();
              }}
              className={`rounded-full border px-4 py-2 text-sm transition-colors ${
                media === m
                  ? "border-soul bg-soul/15 text-soul"
                  : "border-line bg-surface text-muted hover:text-ink"
              } disabled:opacity-40`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* quem fala — o cuidado da persona */}
      <div>
        <p className="mb-2 text-sm text-muted">Quem aparece falando?</p>
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["solo", "Só eu"],
              ["outros", "Eu e mais gente"],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              disabled={recording}
              onClick={() => setVoices(v)}
              className={`rounded-full border px-4 py-2 text-sm transition-colors ${
                voices === v
                  ? "border-soul bg-soul/15 text-soul"
                  : "border-line bg-surface text-muted hover:text-ink"
              } disabled:opacity-40`}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted">
          {voices === "solo"
            ? "Gravando só você, o gêmeo aprende o seu jeito de falar."
            : "Com outras pessoas, isto entra como lembrança do momento — o gêmeo guarda o que aconteceu, mas não imita as outras vozes."}
        </p>
      </div>

      {/* título + tipo */}
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Um título — ex.: A viagem a Buenos Aires"
        className="w-full rounded-xl border border-line bg-surface px-4 py-3 text-ink placeholder:text-muted/60 focus:border-soul focus:outline-none"
      />
      <div className="flex gap-2">
        {(
          [
            ["vivido", "memória real"],
            ["ficcao", "história que escrevi"],
          ] as const
        ).map(([g, label]) => (
          <button
            key={g}
            type="button"
            onClick={() => setGenre(g)}
            className={`rounded-full border px-4 py-2 text-sm transition-colors ${
              genre === g
                ? "border-soul bg-soul/15 text-soul"
                : "border-line bg-surface text-muted hover:text-ink"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* palco: prévia ao vivo (vídeo) ou playback do que foi gravado */}
      {media === "video" && (recording || !blob) && (
        <video
          ref={liveRef}
          playsInline
          muted
          className={`w-full rounded-2xl border border-line bg-black/40 ${
            recording ? "" : "opacity-40"
          }`}
          style={{ aspectRatio: "16 / 9" }}
        />
      )}
      {blob && previewUrl && (
        <div className="rounded-2xl border border-soul/40 bg-surface p-3">
          <p className="mb-2 text-xs text-muted">
            Prévia — {seconds}s · {mb.toFixed(1)} MB
            {mb > MAX_MB && (
              <span className="text-soul"> · acima de {MAX_MB} MB, grave mais curto</span>
            )}
          </p>
          {media === "video" ? (
            <video src={previewUrl} controls playsInline className="w-full rounded-xl" />
          ) : (
            <audio src={previewUrl} controls className="w-full" />
          )}
        </div>
      )}

      {/* controles */}
      <div className="flex flex-wrap items-center gap-3">
        {!recording && !blob && (
          <button
            onClick={start}
            disabled={busy}
            className="flex items-center gap-2 rounded-full bg-soul px-5 py-2.5 text-sm font-medium text-[#241703] transition hover:brightness-110 disabled:opacity-50"
          >
            <span className="h-2.5 w-2.5 rounded-full bg-[#241703]" />
            {media === "video" ? "Gravar vídeo" : "Gravar áudio"}
          </button>
        )}
        {recording && (
          <button
            onClick={stop}
            className="flex items-center gap-2 rounded-full border border-soul px-5 py-2.5 text-sm font-medium text-soul"
          >
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-soul" />
            Parar · {seconds}s
          </button>
        )}
        {blob && !recording && (
          <>
            <button
              onClick={save}
              disabled={busy || mb > MAX_MB}
              className="rounded-full bg-soul px-5 py-2.5 text-sm font-medium text-[#241703] transition hover:brightness-110 disabled:opacity-40"
            >
              {busy ? "Guardando…" : "Guardar no acervo"}
            </button>
            <button
              onClick={() => {
                discard();
                start();
              }}
              disabled={busy}
              className="rounded-full border border-line px-4 py-2 text-sm text-ink transition hover:border-soul disabled:opacity-50"
            >
              Regravar
            </button>
            <button
              onClick={discard}
              disabled={busy}
              className="rounded-full border border-line px-4 py-2 text-sm text-muted transition hover:text-red-300 disabled:opacity-50"
            >
              Descartar
            </button>
          </>
        )}
      </div>

      {media === "video" && (
        <p className="text-xs text-muted">
          Vídeo pesa rápido: o limite de transcrição é {MAX_MB} MB, então prefira
          trechos de até ~1 minuto.
        </p>
      )}

      {msg && (
        <p className="rounded-xl border border-soul/30 bg-soul/5 p-4 text-sm text-ink">
          {msg}
        </p>
      )}
      {error && (
        <p className="rounded-xl border border-soul/40 bg-soul/10 p-4 text-sm text-ink">
          {error}
        </p>
      )}
    </div>
  );
}
