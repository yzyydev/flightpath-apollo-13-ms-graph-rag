// Edit decisions are in seconds. Text is paced to the cut of the narrator.
export const captions = [
  [0.25, 2.77, "Fifty-six hours into Apollo 13,"],
  [2.83, 4.23, "two words stand out."],
  [4.32, 6.11, "“Venting something.”"],
  [6.29, 8.35, "What was escaping?"],
  [8.41, 11.27, "Flightpath uses Microsoft’s GraphRAG"],
  [11.32, 15.08, "to connect the crew’s radio calls\nto the accident report."],
  [15.38, 18.05, "Start with those two words."],
  [18.84, 21.8, "Here’s the crew, looking out the hatch."],
  [22.08, 23.77, "Nine seconds later,"],
  [23.81, 26.02, "the flight director repeats them."],
  [26.12, 28.96, "Neither call names the gas."],
  [29.12, 32.51, "Let’s ask the graph what was venting."],
  [32.96, 34.99, "It links that sighting"],
  [35.06, 37.33, "to two oxygen tanks."],
  [37.59, 39.99, "Now compare the sources."],
  [40.17, 43.89, "Basic search finds two other radio calls."],
  [44.07, 46.21, "All three graph searches"],
  [46.24, 49.12, "cite this paragraph in\nthe review board’s report."],
  [49.62, 51.58, "When tank 2 failed,"],
  [51.64, 55.55, "oxygen also started leaking\nfrom tank 1,"],
  [55.67, 57.22, "or its plumbing."],
  [57.85, 60.43, "So why did they lose power?"],
  [60.69, 63.04, "The fuel cells needed oxygen"],
  [63.09, 65.35, "and hydrogen to make electricity."],
  [65.48, 68.12, "The blast shut two oxygen valves."],
  [68.2, 69.99, "About three minutes later,"],
  [70.03, 72.4, "two fuel cells stopped working."],
  [72.57, 75.59, "The lunar module became their lifeboat."],
  [76.06, 79.47, "All three astronauts made it home."],
];
export const fps = 30,
  seconds = 82;
export const chapters = [
  [0, "Apollo 13"],
  [8.36, "Radio search"],
  [31.68, "Explorer"],
  [37.99, "Compare methods"],
  [47.12, "Source passage"],
  [57.29, "Power loss"],
  [75.31, "Recovery"],
];
// Cut points also drive the pointer's arrival, the click, and the incoming frame.
export const cuts = [
  [8.05, "home", 0.97],
  [11.99, "timeline", 0.53],
  [14.2, "radio", 0.6],
  [16.2, "words", 0.19],
  [18.14, "crew", 0.21],
  [21.86, "calls", 0.29],
  [28.58, "ask", 0.61],
  [31.59, "vent", 0.84],
  [37.99, "methods", 0.53],
  [39.69, "matrix", 0.52],
  [47, "oxygen", 0.67],
  [57.05, "query", 0.55],
  [60.56, "power", 0.7],
  [65.48, "valves", 0.52],
  [71.58, "boat", 0.65],
  [75.25, "safe", 0.66],
  [77.42, "recovery", 1.01],
];
export function subtitleFile() {
  const stamp = (t) =>
    new Date(Math.round(t * 1000))
      .toISOString()
      .slice(11, 23)
      .replace(".", ",");
  return (
    captions
      .map(([a, b, body], i) =>
        [i + 1, stamp(a) + " --> " + stamp(b), body.replaceAll(/·/g, " ")].join(
          "\n",
        ),
      )
      .join("\n\n") + "\n"
  );
}
