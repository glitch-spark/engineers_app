/** Interview shapes shared by the interview pages and components. */
import type {
  CallerMethod, InterviewAppliedBy, InterviewCaller, InterviewResumeLink, InterviewStageEntry,
} from '../../api/endpoints';

export type { CallerMethod, InterviewCaller };

export type AccountRef = { _id: string; name?: string; email?: string; country?: string | null; region?: string | null };
export type CreatorRef = { _id: string; name?: string; email?: string };


export const CALLER_METHOD_OPTIONS: { value: CallerMethod; label: string }[] = [
  { value: 'video', label: 'Video meeting link' },
  { value: 'phone_hushed', label: 'Phone (Hushed)' },
  { value: 'phone_slynumber', label: 'Phone (Slynumber)' },
];

export type Interview = {
  _id: string;
  accountId: AccountRef | string;
  createdBy: CreatorRef | string;
  scheduledAt: string;
  endsAt?: string | null;
  stage?: string | null;
  status?: string | null;
  companyName?: string | null;
  interviewerName?: string | null;
  appliedPosition?: string | null;
  jobUrl?: string | null;
  mainTechStack?: string | null;
  companyUrl?: string | null;
  /** AI summary of the company's website. */
  companyResearch?: string;
  /** Legacy interview-level text; per-round text lives on `stageHistory` entries. */
  transcript?: string;
  note?: string;
  stageHistory?: InterviewStageEntry[];
  caller?: InterviewCaller | null;
  /** The latest round's confirmed flag. */
  confirmed?: boolean;
  /** The resume and job it came from, or why none was found; null on interviews not linked yet. */
  resumeLink?: InterviewResumeLink | null;
  /** Who applied for the job; null on interviews from before the field existed. */
  appliedBy?: InterviewAppliedBy | null;
  ownerName?: string | null;
  ownerEmail?: string | null;
  createdAt?: string;
  updatedAt?: string;
  /** Set by the server for someone else's interview: only company, position, profile, owner and the rounds (no notes,
   * resume, brief or questions). */
  summaryOnly?: boolean;
};

