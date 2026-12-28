"""Run the same bounded searches for the API and the benchmark.

Each method can fail independently. Consumers that stop reading early must
close the async generator so its outstanding jobs are cancelled.
"""

import asyncio
import logging

from atlas.modes import Mode

logger = logging.getLogger("uvicorn.error")
SEARCH_SECONDS = 6


async def retrieve(state, question: str, mode: Mode):
    # The index is read-only. CPU work runs off the event loop so assets and
    # health checks are responsive even during a four-way comparison.
    async with state.limit:
        query = state.search.ask(question, mode)
        return await asyncio.to_thread(asyncio.run, query)


async def search(state, question: str, mode: Mode, examples):
    if mode in examples:
        return {**examples[mode], "example": True}
    async with asyncio.timeout(SEARCH_SECONDS):
        answer = await retrieve(state, question, mode)
        if state.foundry:
            from atlas.foundry.answers import preview

            return preview(answer)
        return answer


async def results(state, question, modes, examples, *, progressive):
    """Deliver retrieved evidence immediately, then each optional synthesis."""
    queue = asyncio.Queue()
    summaries = None
    if state.foundry:
        from atlas.foundry.answers import Summaries

        summaries = Summaries(state.foundry)

    async def run(mode):
        answer = None
        try:
            answer = await search(state, question, mode, examples)
            if summaries and answer["synthesis"]["status"] == "pending":
                if progressive:
                    queue.put_nowait({"mode": mode, "answer": answer, "stage": "evidence"})
                answer = await summaries.finish(answer)
        except Exception as error:  # noqa: BLE001 - never discard evidence or successful siblings
            logger.warning("Search %s unavailable (%s)", mode, type(error).__name__)
            if answer is not None and answer.get("synthesis"):
                answer = {**answer, "synthesis": {**answer["synthesis"], "status": "unavailable"}}
        queue.put_nowait({"mode": mode, "answer": answer})

    jobs = [asyncio.create_task(run(m)) for m in modes]
    remaining = len(jobs)
    try:
        while remaining:
            event = await queue.get()
            if "stage" not in event:
                remaining -= 1
            yield event
    finally:
        for job in jobs:
            job.cancel()
        await asyncio.gather(*jobs, return_exceptions=True)
