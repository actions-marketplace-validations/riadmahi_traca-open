"""Alarm logic of the fictional Oxy monitor, to show code annotations."""

LOW_SPO2 = 90
HOLD_SECONDS = 10


# @req REQ-002
def should_alarm(readings: list[tuple[float, int]]) -> bool:
    """True when SpO2 stayed below 90 % for more than 10 s.

    `readings` are (seconds, spo2) pairs, oldest first.
    """
    low_since = None
    for seconds, spo2 in readings:
        if spo2 >= LOW_SPO2:
            low_since = None
        elif low_since is None:
            low_since = seconds
        elif seconds - low_since > HOLD_SECONDS:
            return True
    return False
