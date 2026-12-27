import {
  Zap,
  Orbit,
  Wrench,
  Radio,
  UserRound,
  Moon,
  Waves,
  ShieldCheck,
  BatteryCharging,
  Satellite,
  Rocket,
  Droplets,
} from "lucide-react";
export const tourQuestion = "How did duct tape save lives?";
export const methodQuestions = {
  basic: "Who said “that roll of gray tape”?",
  local: "What caused the explosion?",
  global: "What were the main challenges of Apollo 13?",
  drift: "How did the astronauts get home?",
} as const;
export const suggestions = [
  { q: methodQuestions.local, icon: Zap },
  { q: "How did the crew get home?", icon: Orbit },
  { q: tourQuestion, icon: Wrench },
  { q: "Who reported the problem?", icon: Radio },
  { q: "Who replaced Ken Mattingly?", icon: UserRound },
  { q: "Why was Aquarius a lifeboat?", icon: Satellite },
  {
    q: "What did the investigation recommend?",
    icon: ShieldCheck,
  },
  { q: "Where did Apollo 13 splash down?", icon: Waves },
  { q: "How did they conserve water?", icon: Droplets },
  {
    q: "How did oxygen loss affect power?",
    icon: BatteryCharging,
  },
  { q: "What was the original landing site?", icon: Moon },
  { q: "What happened during launch?", icon: Rocket },
] as const;
