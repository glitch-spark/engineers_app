import { useAuth } from '../../auth/useAuth';
import type { InterviewStageEntry } from '../../api/endpoints';
import { canRegenerateEvaluation } from '../../lib/evaluationView';
import EvaluationCard from './EvaluationCard';
import LiveSessionReview from './LiveSessionReview';

/** A round's evaluation and live-session review (each hides itself when the server hides it or it is empty). */
export default function RoundEvaluationSection({
  interviewId, ownerId, round,
}: {
  interviewId: string;
  ownerId: string;
  round: InterviewStageEntry;
}) {
  const { user } = useAuth();
  const canEvaluate = !!round.transcript?.trim() || round.status === 'completed';
  // Only rounds that happened (or have a transcript) can have an evaluation or live sessions; skip the requests otherwise.
  if (!canEvaluate && round.status !== 'passed' && round.status !== 'rejected') return null;
  return (
    <>
      <EvaluationCard
        interviewId={interviewId}
        roundId={round.id}
        canRegenerate={canRegenerateEvaluation(user, ownerId, round)}
        canEvaluate={canEvaluate}
      />
      <LiveSessionReview interviewId={interviewId} roundId={round.id} />
    </>
  );
}
