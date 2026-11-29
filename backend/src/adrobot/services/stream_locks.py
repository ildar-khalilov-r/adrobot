"""Process-local coordination of changes to a Keitaro stream and its metadata."""

from asyncio import Lock
from collections.abc import AsyncGenerator
from contextlib import AsyncExitStack, asynccontextmanager
from weakref import WeakValueDictionary


class StreamLocks:
    """The per-stream locks shared by saves and reconciliation in one app process."""

    def __init__(self) -> None:
        self._locks: WeakValueDictionary[int, Lock] = WeakValueDictionary()

    @asynccontextmanager
    async def hold(self, *stream_ids: int) -> AsyncGenerator[None]:
        """Hold locks for these stream IDs in a consistent order."""
        async with AsyncExitStack() as stack:
            for stream_id in sorted(set(stream_ids)):
                lock = self._locks.get(stream_id)
                if lock is None:
                    lock = Lock()
                    self._locks[stream_id] = lock
                await stack.enter_async_context(lock)
            yield
