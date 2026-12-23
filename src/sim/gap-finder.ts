import settings from "../../config/rivals.json";

export type Blocker = { side: number; ahead: number; speed: number };
export type Way = { offset: number; speed: number };
type Path = { from: number; to: number; speed: number; clearance: number };
type Driving = { offset: number; speed: number; reach: number; braking: number };

const CAR_LENGTH_M = 4.6;
const FOLLOWING_SPEED = 2;
const { gaps } = settings;

export function findGap(blockers: readonly Blocker[], driving: Driving): Way {
  const roomy = bestWay(blockers, driving, gaps.roomyM);
  if (roomy.speed >= driving.speed) return roomy;
  const tight = bestWay(blockers, driving, gaps.tightM);
  const squeezing = Math.min(tight.speed, gaps.squeezeSpeed);
  return squeezing > roomy.speed ? { offset: tight.offset, speed: squeezing } : roomy;
}

function bestWay(blockers: readonly Blocker[], { offset: from, speed, reach, braking }: Driving, clearance: number): Way {
  const around = blockers.filter(({ ahead, side }) => ahead > CAR_LENGTH_M || Math.abs(side - from) > clearance);
  let best = { offset: from, speed: 0, score: -Infinity };
  const steps = Math.ceil((reach * 2) / gaps.stepM);
  for (let i = 0; i <= steps; i++) {
    const offset = -reach + (reach * 2 * i) / steps;
    const inTheWay = around.filter((blocker) => isInTheWay(blocker, { from, to: offset, speed, clearance }));
    const safeSpeed = Math.min(...inTheWay.map((blocker) => speedToStopBehind(blocker, braking)));
    const score = Math.min(safeSpeed, gaps.fastEnough) - Math.abs(offset - from) * gaps.swervePenalty;
    if (score > best.score) best = { offset, speed: safeSpeed, score };
  }
  return { offset: best.offset, speed: Math.max(gaps.creepSpeed, best.speed) };
}

function isInTheWay({ side, ahead, speed: theirs }: Blocker, { from, to, speed, clearance }: Path): boolean {
  const closing = Math.max(1, speed - theirs);
  const isFollowing = closing < FOLLOWING_SPEED && ahead > CAR_LENGTH_M;
  const nose = isFollowing ? to : sidewaysAfter(from, to, (ahead - CAR_LENGTH_M) / closing);
  const tail = isFollowing ? to : sidewaysAfter(from, to, (ahead + CAR_LENGTH_M) / closing);
  return side > Math.min(nose, tail) - clearance && side < Math.max(nose, tail) + clearance;
}

function sidewaysAfter(from: number, to: number, seconds: number): number {
  const moved = Math.min(Math.abs(to - from), gaps.sidewaysSpeed * Math.max(0, seconds - gaps.reactionSeconds));
  return to > from ? from + moved : from - moved;
}

function speedToStopBehind({ ahead, speed }: Blocker, braking: number): number {
  const room = Math.max(0, ahead - CAR_LENGTH_M - gaps.keepBackM);
  return Math.sqrt(Math.max(0, speed) ** 2 + 2 * braking * room);
}
