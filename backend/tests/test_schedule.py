from services.debate_engine import calculate_meetings


def test_default_month_weekly():
    assert calculate_meetings('1 month', 'Weekly') == 4


def test_three_months_daily():
    assert calculate_meetings('3 months', 'Daily') == 60


def test_one_day_is_at_least_one_meeting():
    assert calculate_meetings('1 day', 'Weekly') == 1
    assert calculate_meetings('1 day', 'Daily') == 1


def test_biweekly_month():
    assert calculate_meetings('1 month', 'Biweekly') == 2


def test_unknown_values_fall_back():
    assert calculate_meetings('unknown', 'unknown') == 4
