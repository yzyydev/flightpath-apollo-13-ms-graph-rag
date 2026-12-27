# Give a five-minute Flightpath demo

Start the [local app](../README.md#run-it) and choose **Start exploring**. In the introduction, select **1 Open source** to show the original Review Board excerpt. Choose **Open Explorer** to walk through one search or **Explore on my own** to jump to the map.

![The tour opens with a question and the three astronauts connected to Apollo 13](tour.jpg)

In the tour, select **Ask the graph** to run Local search. **Inspect a link** isolates the relationship between the adapter and carbon dioxide. Choose **See the report**, then close it and select the numbered **Crew radio** source. Which details could you verify from each record? **View community** shows how Jack Swigert connects the repair to a crew change.

**Exit tour** lets you continue from the current step in Explorer. Finishing with **Explore on my own** opens a fresh map. It starts with 14 landmarks and 13 links. You can search all entities immediately or choose **Show all 65**.

Watch the guided search on [desktop (49 seconds)](explorer.mp4) or [a phone (30 seconds)](phone.mp4). The [two-minute walkthrough](flightpath.mp4) includes captions and six chapters. Read the [timed captions](flightpath.vtt) or use **Watch demo** on the overview to jump to any timestamp.

| Start | Chapter |
| --- | --- |
| `00:00` | Meet Flightpath and Microsoft GraphRAG. |
| `00:17` | Trace the filter from the radio call to the investigators’ report. |
| `00:51` | Open the map and match numbered sources to the answer. |
| `01:03` | Compare four searches for the same question. |
| `01:15` | Change the size of the indexed passages. |
| `01:24` | Check a model-generated report for errors. |
| `01:39` | Replay the model’s answers with different evidence. |

Returning visitors can select **Open Explorer** directly or use **How it works → Replay introduction**. The **Guided tour** button stays in the workspace header. On phones, switch between the graph and your answer with the controls below the header.

![The Explorer opens with the question field and 14 landmarks](explorer.jpg)

## 0:00 · A human problem

> Three people are breathing in a spacecraft built for two. Spare filters are just a few feet away, but the parts don’t fit. What would you ask Houston for?

Select **How did duct tape save lives?** The highlighted links show that the tape helped build an adapter called the mailbox. Lithium hydroxide inside the filters removed the carbon dioxide.

Hover or focus a numbered citation to light up the matching passage on the graph. The same number can support two sentences. **Fit graph** shows the network around the answer. **Focus selection** frames the highlighted links again.

![A Local answer highlighting the mailbox, gray tape, scrubbers and carbon dioxide](answer.jpg)

Expand **Sources** under the answer and open **A5934**. NASA’s transcript says **gray tape**. This demo maps the phrase “duct tape” to the same entity. Close the passage and open **B7367** from the same list. The Review Board reports that carbon dioxide partial pressure dropped from 7.5 to about 0.1 mm Hg.

**Ask the room** which record tells us how to build the device and which record establishes the outcome. A citation next to a sentence lets us check whether it supports that particular claim.

## 1:15 · Try four searches

Choose **Compare methods**. Each row previews a result. Expand **Compare citations**. Select a passage ID to read its source. In the checked-in demo the three graph methods cite B7367. Basic finds other radio calls that mention the tape. Look at the actual wording before deciding which result is useful.

![A matrix of citations for all four methods](citations.jpg)

- **Basic** starts with the eight closest text passages and extracts up to two quotes. Ask who said “that roll of gray tape” and check `A5940` for the answer.
- **Local** follows named people, events and equipment. Try “How did oxygen loss affect power?”
- **Global** looks across summaries of communities, the tightly linked groups on the map. Try “What were the main challenges of Apollo 13?”
- **DRIFT** starts from reports and asks smaller questions. Try “How did the astronauts get home?” Open **How this answer was found** to see which questions it asked.

Select a method to expand its answer, then choose **How this answer was found → Inspect search records**. Switch from the whole search to one phase. Check marks distinguish the items used in the answer. **Export JSON** saves the answer, record IDs and timing. Multiple methods can agree because they used the same underlying evidence.

## 2:30 · Rewind the flight

Open **Timeline**. It starts at the accident. Use the right arrow to reach `055:55:35`. The transcript records “Houston, we’ve had a problem” and a low-voltage warning. It took investigators much longer to explain the likely ignition source.

![The accident in the 22-event interactive timeline](timeline.jpg)

Open **Telemetry**, switch to **Main buses** and scrub the readings. What would you infer if telemetry briefly showed zero? Look at the timing of the signal interruption. These are reconstructed teaching data. A gap or a dropped signal cannot, by itself, prove that a tank was empty.

Close the chart and use **All events** to find splashdown. Next, open **Sources** and look up `F850`. Compare the flight director’s instructions with `B5623`, written after the flight. The different records preserve different perspectives on the same emergency.

## 3:30 · Change one indexing choice

Open **Index lab**. Ask whether **Roger** is one of the people Houston kept talking to. Read the exchange at `000:00:16`. “Roger” often acknowledges a message.

![A comparison of noun phrase co-occurrences in individual calls and grouped passages](lab.jpg)

The two columns show how often both words occur in the same unit. The number jumps from 28 single calls to 321 groups of calls. A grouped passage can link things said by different people. Turn on **Only in passages**, select a neighbor and read the full passage. Use the crosshair to start from that neighbor. The extracted pairs are an experiment. They are never treated as reviewed links in an answer.

## 4:30 · Try to break it

Ask “What was Fred Haise’s favorite song?” The app should decline to answer. Try a question of your own, then check its sources. The filter can miss unsupported requests. The Explorer uses an extractive model that only selects from the retrieved evidence.

Try “How much did the mission cost?” Select **Search Sources for “cost”**. The word occurs in the transcript. In `F11947`, the flight director is asking what it would cost to keep a guidance system running. The collection can establish what was said without providing a dollar budget. Return to the Explorer and ask `Who said "how much does it cost me to keep the AGS up"?`

Finish with **Sources → A829**. In the middle of an extraordinary voyage, Jack Swigert still needed help with an income tax extension.

## What could you have known?

Go to **Timeline → Radio search**. Select **Alarm**. The clock reads `055:54:54`, close to the bang. The phrase “MAIN B BUS UNDERVOLT” has yet to appear. Choose **Next mention**. At `055:55:35` both searches find Jim Lovell. Expand `A2197` in **Related passages** and check its last line. Rewind one second with the left arrow. What disappeared? The search removes later lines **before** it ranks passages. You can also type a timestamp in **Elapsed time**.

Select **Venting** and press **Next mention** twice. At `056:09:07` Lovell reports “venting something.” At `056:09:16` the flight director repeats it. These are two accounts of the same observation. They do not independently establish what was leaking.

![Exact wording finds a crew call and the flight director’s response, while GraphRAG Basic retrieves earlier conversations](radio.jpg)

In the recorded run, none of the three closest passages contains the exact phrase. Open `A439`. The crew was discussing a waste management vent much earlier in the flight. The words are similar, but the equipment and circumstances are different.

Select **What was venting into space?** to ask Local search about the complete flight. Check which statements come from the transcript and which rely on the investigation. The clock limits only the radio experiment. The flight director loop is partial and the timestamps mark when a line starts. The transcripts cannot tell us everything someone knew at that time.

## Bonus · Catch the model in a mistake

In **Index lab → Model audit**, ask the audience to check the model’s report against the Review Board paragraph. Which gas was measured? What did the crew add? Choose **Compare two runs**, then switch from **Explain the fix** to **Look up a time**. The second graph retrieved the exact instructions in `A5995`. The free-form answer still misunderstood the cue card. Open **See reviewed answer** to check what the Explorer finds in the larger archive.

Select **Ask your own** and leave the pressure question in the box. Set **Starting entities** to one, then choose **Search both**. Repeat with five. Select **Hide shared names and passages**. With five, the second run also reaches `B5328`. Does this extra record help establish the actual limit? Open `B7354` for the mission rule, then `B7367` for the outcome. **Inspect context** shows the tables available to each answer.

The [language model guide](standard.md) explains how to enable live generation, rerun the seven-passage experiment and inspect the generated files.

## Bonus · Follow a mistake back to a prompt

Open **Index lab → Search replay**. Select **All four answers**. Before reading the notes, ask which answer the group would have trusted. Open `A5995` to see how Jack Swigert described fastening the cue card.

Choose **Local → Inspect model calls → Inspect call**. Find “communication tool” in the system message. What object does the report describe? Which object does the answer describe? Switch to **DRIFT** and inspect the three numbered Local calls. Did any retrieve the readback?

Open **Compare prompts** and switch off **Community reports**. Which claim disappeared? Turn off **Entities and relationships** too. Check whether the arch reappeared. The four saved runs keep the original passages in precisely the same order. See [the experiment and its limits](model-methods.md#remove-one-input-at-a-time).

## Controls

On desktop, drag to pan, scroll to zoom, or use the controls at the lower right. Press `/` to search entities. Tab to a graph node, use arrow keys to move, Home to return to the mission and Enter to inspect a node. Escape closes an open dialog or steps out of the selected view. On a touch screen use the graph controls or pinch, then scroll through details. The **How it works** lesson can also be followed without manipulating the map.
