'use client';

import { Check, Copy, Download, FileText, Loader2, Share2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  buildShareTodayFilename,
  buildShareTodayText,
} from '@/domain/share-today-card';
import type { AccountProfile, RankSummary, TodaySummary } from '@/domain/types';
import { renderTodayShareCardPng } from '@/lib/share-today-canvas';

export interface ShareTodayModalProps {
  open: boolean;
  onClose: () => void;
  account: AccountProfile;
  rank: RankSummary;
  today: TodaySummary;
}

export function ShareTodayModal({
  open,
  onClose,
  account,
  rank,
  today,
}: ShareTodayModalProps) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [copiedAction, setCopiedAction] = useState<'image' | 'text' | 'download' | null>(null);

  useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setBlob(null);
      setPreviewUrl(null);
      setGenerateError(null);
      setStatusMessage(null);
      setCopiedAction(null);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;

    setIsGenerating(true);
    setGenerateError(null);
    setStatusMessage(null);
    setCopiedAction(null);

    renderTodayShareCardPng({ account, rank, today })
      .then((renderedBlob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(renderedBlob);
        setBlob(renderedBlob);
        setPreviewUrl(objectUrl);
      })
      .catch(() => {
        if (cancelled) return;
        setGenerateError('Não foi possível gerar a imagem do card agora. Tente novamente.');
      })
      .finally(() => {
        if (!cancelled) {
          setIsGenerating(false);
        }
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [open, account, rank, today]);

  if (!open) return null;

  const filename = buildShareTodayFilename(account, today);

  function handleDownloadPng() {
    if (!blob || !previewUrl) return;
    const link = document.createElement('a');
    link.href = previewUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setCopiedAction('download');
    setStatusMessage(`PNG salvo como ${filename}.`);
  }

  async function handleCopyImage() {
    if (!blob) return;

    const supportsImageClipboard =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.clipboard) &&
      typeof navigator.clipboard.write === 'function' &&
      typeof ClipboardItem !== 'undefined';

    if (!supportsImageClipboard) {
      setCopiedAction(null);
      setStatusMessage('Seu navegador não suporta copiar imagem diretamente. Use "Baixar PNG".');
      return;
    }

    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopiedAction('image');
      setStatusMessage('Imagem copiada para a área de transferência.');
    } catch {
      setCopiedAction(null);
      setStatusMessage('Não foi possível copiar a imagem automaticamente. Use "Baixar PNG".');
    }
  }

  async function handleCopyText() {
    const shareText = buildShareTodayText({ account, rank, today });

    if (
      typeof navigator === 'undefined' ||
      !navigator.clipboard ||
      typeof navigator.clipboard.writeText !== 'function'
    ) {
      setCopiedAction(null);
      setStatusMessage('Seu navegador bloqueou a área de transferência para texto.');
      return;
    }

    try {
      await navigator.clipboard.writeText(shareText);
      setCopiedAction('text');
      setStatusMessage('Resumo em texto copiado para a área de transferência.');
    } catch {
      setCopiedAction(null);
      setStatusMessage('Não foi possível copiar o texto. Verifique as permissões do navegador.');
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="share-today-modal-title"
        className="w-full max-w-2xl overflow-hidden rounded-2xl border border-white/10 bg-[#121721] shadow-2xl shadow-black/60"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#FF4655]/15 text-[#FF4655]">
              <Share2 className="h-4 w-4" />
            </span>
            <div>
              <h3 id="share-today-modal-title" className="text-sm font-bold text-white">
                Compartilhar Resumo de Hoje
              </h3>
              <p className="font-mono text-[11px] text-slate-400">
                PNG 1200×630 · pronto para Discord, WhatsApp e redes
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal de compartilhamento"
            className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition-colors hover:bg-white/[0.1] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 p-5">
          {/* Card preview */}
          <div className="overflow-hidden rounded-xl border border-white/10 bg-[#0B0F17]">
            {isGenerating ? (
              <div className="flex aspect-[1200/630] w-full flex-col items-center justify-center gap-2 text-slate-400">
                <Loader2 className="h-6 w-6 animate-spin text-[#FF4655]" />
                <span className="text-xs font-medium">Gerando card PNG 1200×630...</span>
              </div>
            ) : generateError ? (
              <div className="flex aspect-[1200/630] w-full flex-col items-center justify-center gap-2 p-6 text-center">
                <p className="text-sm font-medium text-[#FF8A94]">{generateError}</p>
              </div>
            ) : previewUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={previewUrl}
                alt={`Card compartilhável do Resumo de Hoje de ${account.gameName}#${account.tagLine}`}
                className="block aspect-[1200/630] w-full object-contain"
              />
            ) : null}
          </div>

          {/* Actions */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={!blob || isGenerating}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#FF4655] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#ff5a68] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {copiedAction === 'download' ? (
                <Check className="h-4 w-4" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Baixar PNG
            </button>

            <button
              type="button"
              onClick={handleCopyImage}
              disabled={!blob || isGenerating}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/12 bg-white/[0.06] px-4 py-2.5 text-sm font-semibold text-slate-100 transition-colors hover:bg-white/[0.11] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {copiedAction === 'image' ? (
                <Check className="h-4 w-4 text-emerald-400" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              Copiar imagem
            </button>

            <button
              type="button"
              onClick={handleCopyText}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/12 bg-white/[0.04] px-4 py-2.5 text-sm font-semibold text-slate-200 transition-colors hover:bg-white/[0.09]"
            >
              {copiedAction === 'text' ? (
                <Check className="h-4 w-4 text-emerald-400" />
              ) : (
                <FileText className="h-4 w-4" />
              )}
              Copiar texto
            </button>
          </div>

          {/* Status feedback */}
          <div role="status" aria-live="polite" className="min-h-5 text-xs text-slate-300">
            {statusMessage ?? (
              <span className="text-slate-500">
                Arquivo: <span className="font-mono text-slate-400">{filename}</span>
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
