# Flightpath interface design

A visitor should be able to ask how a roll of tape helped three astronauts, find the astronauts’ own words and check whether the repair worked. That is the first task we designed around. A second visit should take a single click to return to the Explorer.

![The Apollo 13 overview with two labelled spacecraft and a single main action](flightpath.jpg)

## How the research shaped the experience

This is a review of published design guidance followed by browser testing. We have no usability-study results from visitors. The spaceflight theme is an independent interpretation.

| Reference | What we took from it | Where to see it |
| --- | --- | --- |
| [NASA Horizon color](https://nasa.github.io/hds-core/?path=/docs/foundations-color--docs), [type](https://nasa.github.io/hds-core/?path=/docs/foundations-typography--docs) and [spacing](https://nasa.github.io/hds-core/?path=/docs/foundations-spacing--docs) | Restrain decoration, give typefaces distinct jobs and repeat a small set of spaces. | One large mission title, one filled start button, restrained dividers and a monospaced treatment for times and IDs. We chose a neutral palette specific to Flightpath. |
| JPL’s [Explorer 1](https://github.com/nasa-jpl/explorer-1) and [Stellar](https://github.com/nasa-jpl/stellar) | JPL has distinct systems for a public website and spacecraft operations tools. Our visitors also have two different tasks. | The overview introduces a story. The denser workspace puts questions, the graph and the source reader within reach of one another. Both share the masthead, type and control styles. |
| [GOV.UK start pages](https://design-system.service.gov.uk/patterns/start-using-a-service/) | A person arriving without context needs a reason to start and an obvious next action. | The home screen names the historic event, the records, and Microsoft GraphRAG. The second option is a timed, captioned walkthrough. |
| [USWDS on progressive disclosure](https://designsystem.digital.gov/patterns/complete-a-complex-form/progress-easily/) | Break an unfamiliar process into manageable parts. Show progress and a way back. | Three short screens cover the project, the archive and how to verify an answer. The progress indicator, Back and Skip stay in a consistent order. |
| [GOV.UK details](https://design-system.service.gov.uk/components/details/) and [tabs](https://design-system.service.gov.uk/components/tabs/) | Keep essential evidence visible. Separate unrelated tasks. When people need to compare results, keep them together. | Each answer has inline citations. Four search previews stay together. The underlying records, model calls and search steps open on request. |
| [Microsoft Fluent motion](https://github.com/microsoft/fluentui/blob/master/packages/react-components/react-motion/stories/src/Tokens/index.mdx) and [WCAG animation from interactions](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html) | Let movement explain what changed and offer a way to avoid it. | A short dissolve separates pages. Links trace the search from one entity to another. Reduced motion shows the complete scene immediately. |
| [WCAG status messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html) and [pause, stop, hide](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html) | Make waiting apparent to screen readers and limit automatic motion. | A small signal accompanies the status while a request is pending. Reduced motion keeps the status and removes the animation. After 2.5 seconds the tour offers a direct route to the records. |
| [WCAG use of color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html) and [non-text contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) | Preserve distinctions when hue is unavailable. | Entity shapes match the legend. Solid lines connect entities, dashed lines lead to numbered evidence, and chart traces use distinct line patterns. |
| [WAI disclosure navigation](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/examples/disclosure-navigation/) and [modal dialog practice](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) | A navigation disclosure should work with ordinary Tab navigation. A modal needs a close control, contained focus and a sensible return point. | Open the phone menu, tab through the destinations and press Escape. Try the same sequence with a spacecraft, the video or a source reader. |

## From a first visit to a verified claim

1. **Start exploring** opens the introduction. Someone following a first-time Explorer link also gets the introduction. The main navigation uses links so a visitor can copy an address or open a section in a separate tab. Timeline, Sources, Index lab and How it works can be opened directly.
2. **Meet Microsoft GraphRAG** introduces a graph with a three-item example and a link to [Microsoft’s repository](https://github.com/microsoft/graphrag). **Inside Apollo 13** connects the work to Jack Swigert’s call at 90:38:31 mission time. **Follow the evidence** lets a visitor open an example citation. The quotation and the report excerpt are checked against archive records A5995 and B7367 in the browser tests.
3. On the last introduction screen, **Open Explorer** starts a five-step search. The visitor follows the crew, a Local answer, the relationship R115, two original records and a community. **Explore on my own** bypasses the tour. Returning visitors reach the map directly and can restart from **Guided tour**. **How it works → Replay introduction** brings the introduction back.
4. If the archive download breaks, **Retry archive** is available in the source reader. It restores the source without discarding the answer or restarting the tour. A direct link leads to the original record.
5. **Watch demo** is available independently. Playback starts only on request. The on-screen captions and the time-linked transcript carry the same text. If the browser cannot decode the video, the transcript still opens.

![The first step uses the filter adapter to show how one object connects two pieces of evidence](introduction.jpg)

The introduction keeps its current step in the URL. Completing or skipping it stores only a versioned “seen” flag for this preference. Browsers that block local storage can still finish the tour in the current session. Search history has a separate local store that can be cleared in the Explorer.

## Guiding attention with motion

The [opening scene](tour.jpg) starts with the mission insignia. Three lines draw toward the crew in sequence. Names settle below each portrait. The visitor decides when to ask the question. The graph stays in place during the request, then the answer reveals just the equipment and the measured result. The source reader holds the current scene until the visitor closes it.

The first free exploration view has 14 landmarks and 13 links. The whole archive remains searchable. **Show all 65** expands the graph. Selecting an answer brings its evidence into view. Dragging, zooming or switching to reduced motion interrupts automatic camera movement. All steps, labels and controls work with motion disabled.

## Keeping the screens short

Ask what the visitor can do here. Lead with that action and a single example. Use a short quotation from an original record where it can replace an explanation. Keep the route back to the full record visible.

- **Sources** opens on search and four starting points. **Browse all** and **Filters** reveal the archive tools.
- **Timeline** shows one event at a time. **All events**, **Radio search** and **Telemetry** open separately and return to the same event.
- **Compare methods** shows the current result immediately and fills the remaining rows as each search completes. A single progress message reserves the space for the citation summary. Two-line previews keep the four controls in place as results arrive. Open a row for the full text or retry it if that method failed. Two answers share a label only when the full statements and their evidence match in order. Open either row to check its own search.
- **Index lab** starts the audit with one decision. Visitors can compare model runs or ask their own question without completing the exercise.

## Design rules for future changes

| Role | Rule |
| --- | --- |
| Canvas and depth | Black frames the overview. The workspace uses `#060606` for the canvas, `#0e0e0e` for the panel and `#161616` for raised surfaces. Use hairlines to separate regions. |
| Hierarchy | Inter sets headings, body copy and controls. IBM Plex Mono sets timestamps, values and labels. The overview gives preloaded fonts up to 80 ms to finish before using a stable system fallback. The Apollo 13 title fades in at its final position. |
| Contrast | Check normal text at 4.5:1 or better and large text at 3:1. Aim for 3:1 for essential graphics, control states and focus indicators. Faint stars and separators are decorative. Check text over imagery at each breakpoint. |
| System colors | In [forced colors mode](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/forced-colors), the [diagram rules](../src/contrast.css) use the visitor’s own foreground and background colors together. Underlines flag active options. A native slider replaces the custom mission timeline ticks. |
| Shape | A circle identifies people, a square identifies spacecraft, a hexagon identifies systems, a diamond identifies events and a triangle identifies places. The central mission insignia is a landmark. Dotted outlines and increased brightness identify a selection. |
| Graph | Keep the spatial landmarks stable. Reveal more labels as the visitor zooms in. Prioritize selected entities and cited passages. Preserve the same citation numbers in the answer and on the graph. Every numbered marker has an equivalent source button in the text. |
| Motion | Keep transitions brief. Respect reduced motion. Leave reading and progression under the visitor’s control. |
| Input | Aim for 44 CSS pixels on primary touch controls. Check the [24-pixel target size and spacing rules](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html). Dense graph items also have search, inspector and source-list paths. |
| Smaller screens | Let text flow vertically. On phones, **View graph** and **View answer** bridge the stacked views. Support vertical page swipes over the embedded map. Expand the map for free panning. |

Use the [shared tokens](../src/style.css), [navigation](../src/navigation.css), [overview and introduction](../src/launch.css) and [entity symbols](../src/EntityMark.tsx) when adding controls. The map uses SVGs with text labels. It has a single keyboard entry point for the entities. Arrow keys move between landmarks, Home returns to the center and Enter inspects a selection. Press `/` to search entities outside of text inputs.

## Release checks

Run `npm run verify` for the production build, Python tests, retrieval evaluation and Chromium tests. [First-visit checks](../tests/browser/onboarding.spec.ts) cover routing, reflow, unavailable storage, citations, video failure, keyboard focus, a failed graph load and the tour. [Motion tests](../tests/browser/motion.spec.ts) check the order of the reveal, interruption, reduced motion and small-screen targets. The [workspace tests](../tests/browser/explorer.spec.ts) exercise real searches and source readers. The first screen and introduction should make no graph, archive, API or movie requests until the visitor chooses a feature that needs them.

Recheck [reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) and [unobscured focus](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) with the menu open, text zoomed and the device rotated. Automated checks cover only part of accessibility. Before a public launch, include physical phones and screen readers in the review. Ask first-time visitors to identify what the graph connects, locate Swigert’s instructions and find the measured result independently. Observe which labels and controls they use before offering hints.

Hosting guidance, model boundaries and retained information are in [Operations and privacy](implementation.md#operations-and-privacy).
