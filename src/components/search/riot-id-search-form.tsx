'use client';

import { ArrowRight, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import type { Region } from '@/domain/types';
import {
  parseRiotIdInput,
  REGION_LABELS,
  REGIONS,
  RiotNameSchema,
  RiotTagSchema,
} from '@/domain/validators';

export function RiotIdSearchForm() {
  const router = useRouter();
  const [region, setRegion] = useState<Region>('br');
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function handleNameChange(value: string) {
    setError(null);
    if (value.includes('#')) {
      const parsed = parseRiotIdInput(value);
      if (parsed) {
        setName(parsed.name);
        setTag(parsed.tag);
        return;
      }
      const [left, right = ''] = value.split('#');
      setName(left ?? '');
      setTag(right);
      return;
    }
    setName(value);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    const parsedName = RiotNameSchema.safeParse(name);
    if (!parsedName.success) {
      setError(parsedName.error.issues[0]?.message ?? 'Nome inválido.');
      return;
    }

    const parsedTag = RiotTagSchema.safeParse(tag);
    if (!parsedTag.success) {
      setError(parsedTag.error.issues[0]?.message ?? 'Tag inválida.');
      return;
    }

    setSubmitting(true);
    const url = `/player/${encodeURIComponent(region)}/${encodeURIComponent(parsedName.data)}/${encodeURIComponent(parsedTag.data)}`;
    router.push(url);
  }

  return (
    <form onSubmit={handleSubmit} className="w-full space-y-3" noValidate>
      <div className="flex flex-col gap-2.5 sm:flex-row">
        <div className="sm:w-44">
          <label htmlFor="region-select" className="sr-only">
            Região
          </label>
          <select
            id="region-select"
            value={region}
            onChange={(e) => setRegion(e.target.value as Region)}
            className="h-12 w-full rounded-lg border border-white/10 bg-[#0F141D] px-3.5 text-sm font-medium text-slate-100 outline-none transition-colors focus:border-[#FF4655]"
          >
            {REGIONS.map((r) => (
              <option key={r} value={r} className="bg-[#0F141D]">
                {REGION_LABELS[r]}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-1 items-center overflow-hidden rounded-lg border border-white/10 bg-[#0F141D] focus-within:border-[#FF4655]">
          <div className="flex flex-1 items-center pl-3.5">
            <Search className="mr-2.5 h-4 w-4 shrink-0 text-slate-400" />
            <label htmlFor="riot-name" className="sr-only">
              Nome do jogador ou Nome#TAG
            </label>
            <input
              id="riot-name"
              type="text"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Nome#TAG ou Nome"
              autoComplete="off"
              className="h-12 w-full bg-transparent text-sm text-white placeholder:text-slate-500 outline-none"
            />
          </div>

          <span className="select-none px-1.5 font-mono text-sm font-bold text-slate-500">#</span>

          <label htmlFor="riot-tag" className="sr-only">
            Tag
          </label>
          <input
            id="riot-tag"
            type="text"
            value={tag}
            onChange={(e) => {
              setError(null);
              setTag(e.target.value.replace('#', ''));
            }}
            placeholder="TAG"
            maxLength={5}
            autoComplete="off"
            className="h-12 w-20 sm:w-24 bg-transparent pr-3.5 font-mono text-sm uppercase text-white placeholder:text-slate-500 outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex h-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#FF4655] px-6 text-sm font-semibold text-white shadow-lg shadow-[#FF4655]/25 transition-all hover:bg-[#ff5a68] disabled:opacity-60"
        >
          <span>{submitting ? 'Abrindo...' : 'Monitorar'}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {error ? (
        <p role="alert" className="text-xs font-medium text-[#FF7B86]">
          {error}
        </p>
      ) : (
        <p className="text-xs text-slate-400">
          Dica: cole direto no formato <span className="font-mono text-slate-300">Jogador#BR1</span> para preencher automaticamente.
        </p>
      )}
    </form>
  );
}
