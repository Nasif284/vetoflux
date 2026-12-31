from policy_engine.application.ports.services.stopwatch import Stopwatch
from policy_engine.application.ports.use_cases.scan_content import ContentScan, ContentToScan
from policy_engine.application.use_cases.time_budget import TimeBudget
from policy_engine.domain.errors.policy_engine_errors import PolicyEngineErrors
from policy_engine.domain.services.content_scan import scan_json, scan_text
from policy_engine.domain.value_objects.json_document import JsonDocument, JsonLimits

# S1 waits 50 ms.
TIME_BUDGET_MS = 40.0
MAX_CONTENT_BYTES = 512 * 1024
CONTENT_LIMITS = JsonLimits(max_bytes=MAX_CONTENT_BYTES, max_values=20_000, max_depth=100)


class ScanContentUseCase:
    """Finds what to mask or to watch in a result, a prompt or a reply. All of it, or an error."""

    async def execute(self, content: ContentToScan, stopwatch: Stopwatch) -> ContentScan:
        if (content.json is None) == (content.text is None):
            raise PolicyEngineErrors.validation_failed()
        budget = TimeBudget(stopwatch, TIME_BUDGET_MS, content.caller_waits_ms)
        # Each step is short but cannot be stopped, so the time is checked in between.
        budget.left_ms()
        if content.json is not None:
            size = len(content.json)
            document = JsonDocument.parse(content.json, CONTENT_LIMITS)
            budget.left_ms()
            detections = scan_json(document.root, budget.left_ms)
        else:
            text = content.text or ""
            size = len(text.encode())
            if size > MAX_CONTENT_BYTES:
                raise PolicyEngineErrors.payload_too_large()
            detections = scan_text(text, budget.left_ms)
        budget.left_ms()
        return ContentScan(detections, size)
