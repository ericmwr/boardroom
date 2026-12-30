from crumbline.production.ovens import plan


def test_cleaning_between_different_goods():
    assert plan(["rye", "rye", "wheat"]) == [(0, "rye"), (55, "rye"), (120, "wheat")]
