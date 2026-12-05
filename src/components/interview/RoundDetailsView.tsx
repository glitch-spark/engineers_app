import { useState } from 'react';
import { ChevronDown, ChevronRight, ExternalLink, Linkedin, Video } from 'lucide-react';
import type { InterviewStageEntry } from '../../api/endpoints';
import { interviewTypeLabel, isHttpUrl } from '../../lib/roundDetails';

/** A URL as a link only when it is http(s); anything else (e.g. a stored `javascript:`) stays plain text. */
function SafeLink({ url, children, className = '' }: { url: string; children: React.ReactNode; className?: string }) {
  const href = url.trim();
  if (!isHttpUrl(href)) return <span className="break-all">{url}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer noopener"
      className={`inline-flex max-w-full items-center gap-1 text-sky-700 hover:underline dark:text-sky-400 ${className}`}>
      {children}
    </a>
  );
}

/** A round's interviewers (with prep notes), interview type and meeting link. Renders nothing when there are none. */
export default function RoundDetailsView({ round }: { round: InterviewStageEntry }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const people = round.interviewers ?? [];
  const type = interviewTypeLabel(round.interviewType);
  const meeting = (round.meetingUrl || '').trim();
  if (!people.length && !type && !meeting) return null;
  const toggle = (id: string) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  return (
    <div className="mt-1.5 space-y-1.5 text-xs text-body">
      {(type || meeting) && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {type && <span className="badge">{type}</span>}
          {meeting && (
            <SafeLink url={meeting}>
              <Video size={12} aria-hidden />
              <span className="truncate">Meeting link</span>
              {isHttpUrl(meeting) && <ExternalLink size={11} aria-hidden />}
            </SafeLink>
          )}
        </div>
      )}
      {people.length > 0 && (
        <ul className="space-y-1">
          {people.map((p) => {
            const hasMore = !!(p.notes || p.background);
            const expanded = open.has(p.id);
            return (
              <li key={p.id}>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-medium text-strong">{p.name}</span>
                  {p.roleTitle && <span className="text-muted">{p.roleTitle}</span>}
                  {p.linkedinUrl && (
                    <SafeLink url={p.linkedinUrl}>
                      <Linkedin size={12} aria-hidden /> LinkedIn
                    </SafeLink>
                  )}
                  {hasMore && (
                    <button type="button" aria-expanded={expanded} onClick={() => toggle(p.id)}
                      className="inline-flex items-center gap-0.5 text-[11px] font-medium text-sky-700 hover:underline dark:text-sky-400">
                      {expanded ? <ChevronDown size={11} aria-hidden /> : <ChevronRight size={11} aria-hidden />}
                      Prep notes
                    </button>
                  )}
                </div>
                {hasMore && expanded && (
                  <div className="mt-1 space-y-1 rounded-lg bg-zinc-50 px-2.5 py-1.5 dark:bg-zinc-900/60">
                    {p.notes && <p className="whitespace-pre-wrap">{p.notes}</p>}
                    {p.background && <p className="whitespace-pre-wrap text-muted">{p.background}</p>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** The company's website and its summary: plain text with line breaks, collapsed by default. */
export function CompanyResearchView({ url, research }: { url?: string | null; research?: string }) {
  const [open, setOpen] = useState(false);
  const text = (research || '').trim();
  const site = (url || '').trim();
  if (!site && !text) return null;
  return (
    <>
      <dt className="text-muted">Company</dt>
      <dd className="min-w-0">
        {site && <SafeLink url={site}><span className="truncate">{site.replace(/^https?:\/\//i, '')}</span></SafeLink>}
        {text && (
          <div className={site ? 'mt-1' : ''}>
            <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)}
              className="inline-flex items-center gap-0.5 text-xs font-medium text-sky-700 hover:underline dark:text-sky-400">
              {open ? <ChevronDown size={12} aria-hidden /> : <ChevronRight size={12} aria-hidden />}
              Company research
            </button>
            {open && (
              <p className="mt-1 whitespace-pre-wrap rounded-lg bg-zinc-50 px-2.5 py-1.5 text-xs text-body dark:bg-zinc-900/60">{text}</p>
            )}
          </div>
        )}
      </dd>
    </>
  );
}
