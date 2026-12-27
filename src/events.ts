// Each timestamp describes an event or the start of a recorded call. The
// Board often gives rounded times. Quotes are joined directly from the archive.
type Event = {
  time: string;
  title: string;
  story: string;
  refs: string[];
  node: string;
  question: string;
  quote?: [source: string, clock: string];
  approximate?: boolean;
};
export const events: Event[] = [
  {
    time: "000:00:00",
    title: "Liftoff in Florida",
    node: "launch",
    refs: ["B3907", "A1"],
    quote: ["A1", "000:00:02"],
    story:
      "Three astronauts leave Florida on a Saturn V. When one engine cuts out early, the others burn longer.",
    question: "What happened during launch?",
  },
  {
    time: "002:35:46",
    title: "A push toward the Moon",
    node: "sivb",
    refs: ["B4523"],
    story:
      "The third stage restarts. The new path would carry Apollo 13 around the Moon and back toward Earth.",
    question: "What was the original landing site?",
  },
  {
    time: "024:18:32",
    title: "An overdue tax return",
    node: "swigert",
    refs: ["A823", "A829", "B4490"],
    quote: ["A829", "024:18:32"],
    story:
      "Jack Swigert joined the crew at the last minute. Midflight, he asks Houston for a tax extension.",
    question: "Why did Swigert ask for a tax extension?",
  },
  {
    time: "030:40:49",
    title: "Leaving free return",
    node: "return",
    refs: ["B4566"],
    story:
      "A course change sets up the lunar landing. The crew will need another maneuver to get home.",
    question: "How did they restore the free-return trajectory?",
  },
  {
    time: "046:40:02",
    title: "An impossible reading",
    node: "gauge",
    refs: ["B4581"],
    story:
      "Oxygen tank 2’s gauge jumps from 82 percent to more than full. The crew can no longer trust it.",
    question: "What went wrong with the oxygen gauge?",
  },
  {
    time: "055:52:58",
    title: "A routine request",
    node: "stir",
    refs: ["A2190", "B4621"],
    quote: ["A2190", "055:52:58"],
    story:
      "Houston requests another tank stir. The fans in oxygen tank 2 start at 055:53:20.",
    question: "Why did Houston ask for a tank stir?",
  },
  {
    time: "055:54:54",
    title: "A bang and an alarm",
    node: "accident",
    refs: ["B4621", "B4633", "B5623"],
    approximate: true,
    story:
      "The crew hears a bang. A low-voltage alarm sounds, and nearly all telemetry cuts out for 1.8 seconds.",
    question: "What caused the explosion?",
  },
  {
    time: "055:55:35",
    title: "“Houston, we’ve had a problem.”",
    node: "lovell",
    refs: ["A2197", "B4621"],
    quote: ["A2197", "055:55:35"],
    story:
      "Houston asks for a repeat. Jim Lovell reports a voltage drop on one of the two main electrical buses.",
    question: "Who reported the problem?",
  },
  {
    time: "056:09:07",
    title: "Venting into space",
    node: "vent",
    refs: ["A2239", "B4633"],
    quote: ["A2239", "056:09:07"],
    story:
      "Through the hatch, Jim Lovell sees something escaping from the spacecraft.",
    question: "What was venting into space?",
  },
  {
    time: "056:10:45",
    title: "A fallback in Houston",
    node: "director",
    refs: ["F850", "F3093"],
    quote: ["F850", "056:10:45"],
    story:
      "The flight director wants to protect the last working fuel cell and the command module batteries.",
    question: "How did Mission Control help the crew survive?",
  },
  {
    time: "057:23:11",
    title: "A lifeboat plan",
    node: "telmu",
    refs: ["F3093"],
    quote: ["F3093", "057:23:11"],
    story:
      "Houston considers using the lander as a lifeboat. Some of the instructions are only available on the ground.",
    question: "Why was Aquarius a lifeboat?",
  },
  {
    time: "058:00:18",
    title: "Calling from Aquarius",
    node: "aquarius",
    refs: ["A2543", "B5281"],
    quote: ["A2543", "058:00:18"],
    story:
      "Fred Haise calls from the lander. By 058:40, Aquarius handles guidance and the command and service module systems are off.",
    question: "How did they conserve water?",
  },
  {
    time: "061:30:00",
    title: "Back on a return path",
    node: "descent",
    refs: ["B3993", "B7508"],
    approximate: true,
    story:
      "The lander’s engine changes speed by 38 feet per second, restoring a free-return path toward the Indian Ocean.",
    question: "How was the descent engine used?",
  },
  {
    time: "077:56:40",
    title: "A signal from the Moon",
    node: "sivb",
    refs: ["B4547"],
    story:
      "The discarded third stage hits the Moon. A seismometer left by Apollo 12 detects vibrations for nearly four hours.",
    question: "Did Apollo 13 carry out a science experiment?",
  },
  {
    time: "079:28:00",
    title: "Nine hours saved",
    node: "burn",
    refs: ["B4002", "B7508"],
    approximate: true,
    story:
      "The crew fires the lander’s engine again, cutting nine hours off the return and moving splashdown to the Pacific.",
    question: "How did the PC+2 burn shorten the trip?",
  },
  {
    time: "090:09:17",
    title: "Tape, bags and a cue card",
    node: "tape",
    refs: ["A5934", "A5995", "A6017"],
    quote: ["A5934", "090:09:17"],
    story:
      "Carbon dioxide is building up. Houston lists the materials needed to adapt the command module’s spare filters.",
    question: "How did duct tape save lives?",
  },
  {
    time: "093:00:00",
    title: "The mailbox works",
    node: "mailbox",
    refs: ["B7354", "B7367"],
    approximate: true,
    story:
      "Carbon dioxide pressure falls from 7.5 to about 0.1 mm Hg. Extra cartridges keep it below 2 for the rest of the flight.",
    question: "What was the mailbox made of?",
  },
  {
    time: "112:00:00",
    title: "Power for reentry",
    node: "batteries",
    refs: ["B7474"],
    approximate: true,
    story:
      "The crew recharges two command module batteries. Both are full by hour 128.",
    question: "How did they recharge the batteries?",
  },
  {
    time: "132:37:40",
    title: "Too cold to sleep",
    node: "shutdown",
    refs: ["A9795"],
    quote: ["A9795", "132:37:40"],
    story:
      "Swigert tells Houston how hard it is to sleep in the cold spacecraft.",
    question: "Why was it so cold?",
  },
  {
    time: "138:04:46",
    title: "Seeing the damage",
    node: "service",
    refs: ["B4032", "A10256"],
    quote: ["A10256", "138:04:46"],
    story:
      "After releasing the service module, the astronauts see an entire panel missing.",
    question: "What damage did the astronauts photograph?",
  },
  {
    time: "141:30:05",
    title: "Farewell, Aquarius",
    node: "odyssey",
    refs: ["B4032", "A10728"],
    quote: ["A10728", "141:30:05"],
    story:
      "Back in Odyssey, the crew releases the lander that kept them alive. Houston sends a final thank you.",
    question: "What happened during reentry?",
  },
  {
    time: "142:54:41",
    title: "Safe in the Pacific",
    node: "landing",
    refs: ["B4041", "A10869"],
    quote: ["A10869", "142:54:44"],
    story:
      "Odyssey splashes down about 3½ nautical miles from USS Iwo Jima. All three astronauts survive.",
    question: "Where did Apollo 13 splash down?",
  },
];
