import { getBrowserClient } from "./client";

export type PollStatus = "off" | "open" | "closed";

type Candidate = { id: string; name: string };
type Editor = { revision: number; matchRevision: number };

export type MatchStory = {
  recap: string;
  awards?: {
    captainPick: Candidate | null;
    pollStatus: PollStatus;
    candidates: Candidate[];
    canVote: boolean;
    myVote: string | null;
    tally: (Candidate & { votes: number })[];
  };
  editor?: Editor;
};

export type RecapDraft = {
  recap: string;
  pick: string;
  pollStatus: PollStatus;
};

async function storyRequest(name: string, args: Record<string, unknown>) {
  const { data, error } = await getBrowserClient().rpc(name, args);
  if (error) throw new Error(error.message);
  return data as MatchStory;
}

export function readMatchStory(matchId: string) {
  return storyRequest("get_match_story", { p_match_id: matchId });
}

export function saveMatchStory(matchId: string, editor: Editor, draft: RecapDraft) {
  return storyRequest("save_match_story", {
    p_match_id: matchId,
    p_expected_match_revision: editor.matchRevision,
    p_expected_revision: editor.revision,
    p_recap: draft.recap,
    p_pick: draft.pick || null,
    p_poll_status: draft.pollStatus,
  });
}

export function castMatchMvpVote(matchId: string, playerId: string) {
  return storyRequest("cast_match_mvp_vote", {
    p_match_id: matchId,
    p_player_id: playerId,
  });
}
