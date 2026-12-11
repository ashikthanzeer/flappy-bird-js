-- Apply once to existing projects to allow 'aura' in leaderboard_scores.mode.
ALTER TABLE public.leaderboard_scores
  DROP CONSTRAINT IF EXISTS leaderboard_scores_mode_check;

ALTER TABLE public.leaderboard_scores
  ADD CONSTRAINT leaderboard_scores_mode_check
  CHECK (mode IN ('classic', 'chaos', 'vedivepp', 'aura'));
