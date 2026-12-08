"""Best walking order for a craft trail.

A trail has 2 to 6 makers. With so few stops we can simply try every
possible order (6 makers = 720 orders) and keep the shortest one. This is
a tiny "travelling salesman" problem: for big numbers of stops it would be
far too slow, but for 6 it takes a few milliseconds.

The distances between the stops come from PostGIS (in metres), see
distance_table() below. They are straight-line distances, not distances along
the streets, so the order is the one with the stops closest together. OSRM
then draws the real walking route for that order. In the city centre this is
usually the same order as the shortest street route, but not always.
"""

from itertools import permutations

from django.contrib.gis.db.models.functions import Distance

from .models import ArtisanLocation


def distance_table(points, makers):
    """Distance in metres between every pair of points, measured by PostGIS.

    points: a list of GEOS Points (an optional start point first, then
    the makers). makers: the ArtisanLocation objects in the same order as
    their points. Returns table[i][j] = metres from points[i] to points[j].
    """
    maker_ids = [maker.id for maker in makers]
    # Index of each maker in "points" (the start point, if any, is before them).
    offset = len(points) - len(makers)
    table = [[0.0] * len(points) for _ in points]

    for i, point in enumerate(points):
        # One query per point: its distance to every maker (geodesic metres).
        distances = (
            ArtisanLocation.objects
            .filter(id__in=maker_ids)
            .annotate(distance=Distance("location", point))
            .values_list("id", "distance")
        )
        for maker_id, distance in distances:
            j = maker_ids.index(maker_id) + offset
            table[i][j] = distance.m
            table[j][i] = distance.m

    return table


def best_order(table, has_start):
    """Order of the stops with the shortest total straight-line distance.

    table: from distance_table(). If has_start is True, row 0 is the start
    point and the walk must begin there. Without a start point the trail can
    begin at any maker. The walk does not return to the start.

    Returns the list of point indexes in walking order (without the start).
    """
    first_stop = 1 if has_start else 0
    stops = range(first_stop, len(table))

    best = None
    best_length = None

    for order in permutations(stops):
        path = ([0] if has_start else []) + list(order)
        length = sum(table[a][b] for a, b in zip(path, path[1:]))
        # Strict "<": with a tie the first order tried (the order the user
        # picked) wins, so the result does not jump around.
        if best_length is None or length < best_length:
            best, best_length = list(order), length

    return best
