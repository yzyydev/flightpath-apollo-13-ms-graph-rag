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
      "Three astronauts leave Kennedy Space Center aboard a Saturn V. The second stage loses its center engine early. The other engines burn longer to make up the difference.",
    question: "What happened during launch?",
  },
  {
    time: "002:35:46",
    title: "A push toward the Moon",
    node: "sivb",
    refs: ["B4523"],
    story:
      "The third stage restarts. For now, the spacecraft is on a free-return trajectory. Gravity would bring it back around the Moon toward Earth without another large burn.",
    question: "What was the original landing site?",
  },
  {
    time: "024:18:32",
    title: "An overdue tax return",
    node: "swigert",
    refs: ["A823", "A829", "B4490"],
    quote: ["A829", "024:18:32"],
    story:
      "One consequence of a last-minute crew change is still on Jack Swigert’s mind. He asks for help with a tax extension, to the amusement of Mission Control.",
    question: "Why did Swigert ask for a tax extension?",
  },
  {
    time: "030:40:49",
    title: "Leaving free return",
    node: "return",
    refs: ["B4566"],
    story:
      "The service module engine fires to put the crew on a better path for the planned landing. Their new route will require another maneuver to get them back to Earth.",
    question: "How did they restore the free-return trajectory?",
  },
  {
    time: "046:40:02",
    title: "An impossible reading",
    node: "gauge",
    refs: ["B4581"],
    story:
      "During a routine stir, the quantity gauge for oxygen tank 2 jumps from about 82 percent to more than full. The crew has lost a reliable way to see how much is left in that tank.",
    question: "What went wrong with the oxygen gauge?",
  },
  {
    time: "055:52:58",
    title: "A routine request",
    node: "stir",
    refs: ["A2190", "B4621"],
    quote: ["A2190", "055:52:58"],
    story:
      "Houston asks for another stir of the cryogenic tanks. The electrical record later shows the fans in oxygen tank 2 starting at 055:53:20.",
    question: "Why did Houston ask for a tank stir?",
  },
  {
    time: "055:54:54",
    title: "A bang and an alarm",
    node: "accident",
    refs: ["B4621", "B4633", "B5623"],
    approximate: true,
    story:
      "Nearly all telemetry drops out for 1.8 seconds. The crew hears a bang and a low-voltage warning sounds. Only later will investigators piece together what happened inside the oxygen tank.",
    question: "What caused the explosion?",
  },
  {
    time: "055:55:35",
    title: "“Houston, we’ve had a problem.”",
    node: "lovell",
    refs: ["A2197", "B4621"],
    quote: ["A2197", "055:55:35"],
    story:
      "Houston asks the crew to repeat the call. Commander Jim Lovell identifies the immediate symptom, a voltage drop on one of the spacecraft’s two main electrical buses.",
    question: "Who reported the problem?",
  },
  {
    time: "056:09:07",
    title: "Venting into space",
    node: "vent",
    refs: ["A2239", "B4633"],
    quote: ["A2239", "056:09:07"],
    story:
      "A look through the hatch gives the crew a clue an instrument alone cannot provide. Lovell can see something escaping from the spacecraft.",
    question: "What was venting into space?",
  },
  {
    time: "056:10:45",
    title: "A fallback in Houston",
    node: "director",
    refs: ["F850", "F3093"],
    quote: ["F850", "056:10:45"],
    story:
      "On the internal loop the flight director points out that the lunar module is still attached. The priority is to protect the remaining fuel cell and the command module batteries.",
    question: "How did Mission Control help the crew survive?",
  },
  {
    time: "057:23:11",
    title: "A lifeboat plan",
    node: "telmu",
    refs: ["F3093"],
    quote: ["F3093", "057:23:11"],
    story:
      "The lunar module specialist known as TELMU discusses a way to use the lander to get home. Some of the procedures the team needs exist only on the ground.",
    question: "Why was Aquarius a lifeboat?",
  },
  {
    time: "058:00:18",
    title: "Calling from Aquarius",
    node: "aquarius",
    refs: ["A2543", "B5281"],
    quote: ["A2543", "058:00:18"],
    story:
      "Fred Haise calls from the lunar module. By 058:40, guidance has been transferred to Aquarius and the command and service module systems are switched off.",
    question: "How did they conserve water?",
  },
  {
    time: "061:30:00",
    title: "Back on a return path",
    node: "descent",
    refs: ["B3993", "B7508"],
    approximate: true,
    story:
      "The lander’s descent engine changes the spacecraft’s speed by 38 feet per second. It puts the crew back on a free-return path, with a projected landing in the Indian Ocean.",
    question: "How was the descent engine used?",
  },
  {
    time: "077:56:40",
    title: "A signal from the Moon",
    node: "sivb",
    refs: ["B4547"],
    story:
      "A part of the original science plan succeeds. The discarded third stage hits the lunar surface. A seismometer left by Apollo 12 relays signals that last almost four hours.",
    question: "Did Apollo 13 carry out a science experiment?",
  },
  {
    time: "079:28:00",
    title: "Nine hours saved",
    node: "burn",
    refs: ["B4002", "B7508"],
    approximate: true,
    story:
      "Two hours after swinging past the Moon, the crew fires the lander’s descent engine again. The burn shortens the return by about nine hours and moves the landing point into the Pacific.",
    question: "How did the PC+2 burn shorten the trip?",
  },
  {
    time: "090:09:17",
    title: "Tape, bags and a cue card",
    node: "tape",
    refs: ["A5934", "A5995", "A6017"],
    quote: ["A5934", "090:09:17"],
    story:
      "Carbon dioxide is accumulating in the lander. Houston reads out a shopping list for an adapter to make the command module’s spare filters fit. The crew must build it from what they have.",
    question: "How did duct tape save lives?",
  },
  {
    time: "093:00:00",
    title: "The mailbox works",
    node: "mailbox",
    refs: ["B7354", "B7367"],
    approximate: true,
    story:
      "The new filter adapter brings the partial pressure of carbon dioxide down from 7.5 to about 0.1 mm Hg. Extra cartridges keep it below 2 for the rest of the flight.",
    question: "What was the mailbox made of?",
  },
  {
    time: "112:00:00",
    title: "Power for reentry",
    node: "batteries",
    refs: ["B7474"],
    approximate: true,
    story:
      "The crew starts recharging two command module batteries. By hour 128 both are fully charged, leaving a larger margin of safety for the last part of the flight.",
    question: "How did they recharge the batteries?",
  },
  {
    time: "132:37:40",
    title: "Too cold to sleep",
    node: "shutdown",
    refs: ["A9795"],
    quote: ["A9795", "132:37:40"],
    story:
      "As reentry preparations approach, Swigert tells Houston how hard it has been to sleep in the cold spacecraft.",
    question: "Why was it so cold?",
  },
  {
    time: "138:04:46",
    title: "Seeing the damage",
    node: "service",
    refs: ["B4032", "A10256"],
    quote: ["A10256", "138:04:46"],
    story:
      "The crew has jettisoned the service module. Now they can see what the explosion did to it. An entire external panel is missing.",
    question: "What damage did the astronauts photograph?",
  },
  {
    time: "141:30:05",
    title: "Farewell, Aquarius",
    node: "odyssey",
    refs: ["B4032", "A10728"],
    quote: ["A10728", "141:30:05"],
    story:
      "Back inside the command module Odyssey, the crew releases the lander that kept them alive. Houston sends a final thank you.",
    question: "What happened during reentry?",
  },
  {
    time: "142:54:41",
    title: "Safe in the Pacific",
    node: "landing",
    refs: ["B4041", "A10869"],
    quote: ["A10869", "142:54:44"],
    story:
      "Odyssey lands about three and a half nautical miles from USS Iwo Jima. All three astronauts have survived. The recovery team’s radio confirmation follows seconds after touchdown.",
    question: "Where did Apollo 13 splash down?",
  },
];
