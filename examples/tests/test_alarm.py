from src.alarm import should_alarm


def test_REQ_002_alarm_after_ten_seconds_low():
    readings = [(t, 88) for t in range(12)]
    assert should_alarm(readings)


def test_REQ_002_no_alarm_when_it_recovers():
    readings = [(0, 88), (5, 95), (12, 88)]
    assert not should_alarm(readings)
