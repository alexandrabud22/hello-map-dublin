import json
from pathlib import Path

from django.contrib.gis.geos import LineString, MultiPolygon, Point, Polygon
from django.core.management.base import BaseCommand
from django.db import transaction

from heritage.models import ArtisanLocation, CulturalRegion, HeritageRoute

# Simplified area boundaries for the demo, not official boundaries.
REGIONS = [
    {
        "name": "Temple Bar",
        "region_type": "Historic Quarter",
        "description": (
            "Cobbled cultural quarter between Dame Street and the "
            "Liffey, home to galleries, studios and craft markets."
        ),
        "boundary": [
            (-6.2710, 53.3456), (-6.2650, 53.3463), (-6.2590, 53.3469),
            (-6.2594, 53.3446), (-6.2650, 53.3441), (-6.2706, 53.3437),
        ],
    },
    {
        "name": "The Liberties",
        "region_type": "Craft & Market District",
        "description": (
            "One of Dublin's oldest neighbourhoods, historically known "
            "for weaving, brewing, distilling and antiques."
        ),
        "boundary": [
            (-6.2900, 53.3432), (-6.2800, 53.3438), (-6.2720, 53.3432),
            (-6.2712, 53.3385), (-6.2790, 53.3365), (-6.2905, 53.3380),
        ],
    },
    {
        "name": "Smithfield & Stoneybatter",
        "region_type": "Urban Village",
        "description": (
            "Former market district north of the Liffey with a strong "
            "community of independent makers."
        ),
        "boundary": [
            (-6.2930, 53.3462), (-6.2735, 53.3460), (-6.2725, 53.3530),
            (-6.2800, 53.3580), (-6.2920, 53.3570),
        ],
    },
    {
        "name": "Docklands",
        "region_type": "Waterfront Regeneration",
        "description": (
            "Regenerated port area around the Grand Canal Dock and "
            "North Wall, mixing maritime heritage with new studios."
        ),
        "boundary": [
            (-6.2500, 53.3480), (-6.2280, 53.3500), (-6.2280, 53.3420),
            (-6.2350, 53.3385), (-6.2440, 53.3400), (-6.2500, 53.3445),
        ],
    },
]

# Read the stored route shapes instead of requesting new routes.
ROUTES_FILE = (
    Path(__file__).resolve().parents[2] / "data" / "heritage_routes.geojson"
)

def load_route_features():
    with open(ROUTES_FILE, encoding="utf-8") as file:
        return json.load(file)["features"]

ARTISANS = [

    ("Temple Bar Pottery Studio", "Aoife Murphy", "POTTERY",
     "Temple Bar, Dublin 2", -6.2675, 53.3455, "10:00 - 18:00",
     "Traditional handmade pottery and ceramic workshops."),
    ("Cow's Lane Print Studio", "Ciara Byrne", "PAINTING",
     "Cow's Lane, Dublin 8", -6.2695, 53.3448, "11:00 - 17:00",
     "Hand-printed Irish landscapes and Celtic designs."),

    ("Thomas Street Textiles", "Orla Doyle", "TEXTILES",
     "Thomas Street, Dublin 8", -6.2815, 53.3433, "09:30 - 17:00",
     "Traditional Irish tweed and woven textiles."),
    ("Francis Street Woodturners", "Declan Walsh", "WOODCARVING",
     "Francis Street, Dublin 8", -6.2752, 53.3412, "10:00 - 18:00",
     "Hand-turned bowls and furniture from Irish hardwoods."),
    ("Coombe Leather Works", "Padraig Nolan", "LEATHER",
     "The Coombe, Dublin 8", -6.2768, 53.3393, "10:00 - 17:30",
     "Hand-stitched leather goods using traditional methods."),

    ("Dublin Weaving Workshop", "Niamh Kelly", "WEAVING",
     "Smithfield, Dublin 7", -6.2785, 53.3488, "09:30 - 17:30",
     "Traditional textile weaving and craft demonstrations."),
    ("Celtic Woodcraft Studio", "Sean O'Brien", "WOODCARVING",
     "Dublin 7", -6.2860, 53.3560, "11:00 - 17:00",
     "Hand-carved traditional wooden crafts."),
    ("Stoneybatter Silversmiths", "Grainne Ryan", "JEWELLERY",
     "Manor Street, Dublin 7", -6.2848, 53.3527, "10:00 - 18:00",
     "Silver jewellery inspired by Celtic knotwork."),

    ("Grand Canal Glass & Clay", "Eoin Fitzgerald", "POTTERY",
     "Grand Canal Dock, Dublin 2", -6.2385, 53.3412, "10:00 - 16:00",
     "Contemporary ceramics and studio glass."),
    ("North Wall Sail & Canvas", "Siobhan Keane", "TEXTILES",
     "North Wall Quay, Dublin 1", -6.2330, 53.3470, "09:00 - 17:00",
     "Canvas bags and goods made with old sail-making skills."),

    ("Portobello Bookbinders", "Liam Brennan", "OTHER",
     "Portobello, Dublin 8", -6.2650, 53.3315, "11:00 - 17:00",
     "Hand-bound notebooks and book restoration."),
    ("Phibsborough Stained Glass", "Maeve Duffy", "PAINTING",
     "Phibsborough, Dublin 7", -6.2730, 53.3600, "10:00 - 16:00",
     "Stained glass panels in traditional Irish styles."),
]

# More fictional makers added for Assignment 2, spread across Dublin so the
# searches, clusters and region insights have more to show. They can be
# added to an existing database with: python manage.py add_more_artisans
MORE_ARTISANS = [
    ("Dame Street Silver", "Roisin Clarke", "JEWELLERY",
     "Dame Street, Dublin 2", -6.2650, 53.3440, "10:00 - 18:00",
     "Silver rings and pendants with Ogham inscriptions."),
    ("Capel Street Knitters", "Brid Gallagher", "TEXTILES",
     "Capel Street, Dublin 1", -6.2695, 53.3480, "09:30 - 17:30",
     "Aran jumpers and hand-knitted scarves."),
    ("Meath Street Tannery", "Ciaran Daly", "LEATHER",
     "Meath Street, Dublin 8", -6.2775, 53.3415, "10:00 - 17:00",
     "Belts, wallets and satchels from vegetable-tanned leather."),
    ("Kilmainham Forge", "Tadhg Murray", "OTHER",
     "Inchicore Road, Dublin 8", -6.3030, 53.3405, "By appointment",
     "Blacksmith making gates, hooks and fire tools."),
    ("Rathmines Loom Room", "Saoirse Quinn", "WEAVING",
     "Rathmines Road, Dublin 6", -6.2655, 53.3225, "10:00 - 16:00",
     "Weaving classes and hand-woven throws."),
    ("Ranelagh Clay Works", "Fiona Healy", "POTTERY",
     "Ranelagh, Dublin 6", -6.2560, 53.3260, "11:00 - 18:00",
     "Wheel-thrown mugs and bowls with Irish glazes."),
    ("Ringsend Boat Carvers", "Dermot Lynch", "WOODCARVING",
     "Ringsend, Dublin 4", -6.2270, 53.3415, "09:00 - 16:00",
     "Carved oars, boat models and driftwood pieces."),
    ("Drumcondra Harp Makers", "Una Whelan", "OTHER",
     "Drumcondra Road, Dublin 9", -6.2580, 53.3690, "By appointment",
     "Small Irish harps built and repaired by hand."),
    ("Glasnevin Botanic Prints", "Aisling Barry", "PAINTING",
     "Botanic Road, Dublin 9", -6.2700, 53.3700, "10:00 - 17:00",
     "Botanical prints and watercolours of native plants."),
    ("Clontarf Basket Weavers", "Colm Farrell", "WEAVING",
     "Vernon Avenue, Clontarf", -6.1970, 53.3660, "10:00 - 16:00",
     "Willow baskets and creels woven the traditional way."),
    ("Howth Harbour Pottery", "Eimear Hughes", "POTTERY",
     "Harbour Road, Howth", -6.0668, 53.3887, "11:00 - 17:00",
     "Sea-inspired ceramics glazed with local sand."),
    ("Blackrock Market Jewellers", "Niall Kavanagh", "JEWELLERY",
     "Main Street, Blackrock", -6.1780, 53.3015, "10:00 - 17:00",
     "Jewellery made from sea glass and recycled silver."),
    ("Dun Laoghaire Leather Studio", "Grace Moran", "LEATHER",
     "George's Street, Dun Laoghaire", -6.1345, 53.2910, "10:00 - 18:00",
     "Hand-stitched bags and journal covers."),
    ("Dalkey Lace & Linen", "Sinead Power", "TEXTILES",
     "Castle Street, Dalkey", -6.0995, 53.2775, "11:00 - 17:00",
     "Carrickmacross-style lace and embroidered linen."),
]

class Command(BaseCommand):
    help = "Load HeritageConnect sample regions, routes and artisans."

    def add_arguments(self, parser):
        # Used on container start-up: only load when the database is new,
        # so saved data is never replaced.
        parser.add_argument(
            "--if-empty",
            action="store_true",
            help="Only load the sample data if there are no regions yet.",
        )

    # Roll back the load if any part fails.
    @transaction.atomic
    def handle(self, *args, **options):
        if options["if_empty"] and CulturalRegion.objects.exists():
            self.stdout.write("Sample data already loaded, skipping.")
            return

        self.stdout.write("Loading HeritageConnect sample data...")

        sample_names = [artisan[0] for artisan in ARTISANS + MORE_ARTISANS]
        deleted_artisans, _ = (
            ArtisanLocation.objects
            .filter(owner__isnull=True, name__in=sample_names)
            .delete()
        )
        HeritageRoute.objects.all().delete()
        CulturalRegion.objects.all().delete()

        for region in REGIONS:
            ring = region["boundary"] + [region["boundary"][0]]
            boundary = Polygon(ring, srid=4326)
            if not boundary.valid:
                raise ValueError(f"{region['name']}: {boundary.valid_reason}")

            CulturalRegion.objects.create(
                name=region["name"],
                region_type=region["region_type"],
                description=region["description"],
                # Regions are stored as MultiPolygons.
                boundary=MultiPolygon(boundary, srid=4326),
            )

        for feature in load_route_features():
            properties = feature["properties"]

            HeritageRoute.objects.create(
                name=properties["name"],
                route_type=properties["route_type"],
                description=properties["description"],
                path=LineString(
                    feature["geometry"]["coordinates"], srid=4326
                ),
            )

        for (name, artisan, craft, address, lng, lat,
             hours, description) in ARTISANS + MORE_ARTISANS:

            ArtisanLocation.objects.create(
                name=name,
                artisan_name=artisan,
                craft_type=craft,
                address=address,
                location=Point(lng, lat, srid=4326),
                opening_hours=hours,
                description=description,
            )

        relinked = 0
        for artisan in ArtisanLocation.objects.exclude(
            owner__isnull=True, name__in=sample_names
        ):
            artisan.region = (
                CulturalRegion.objects
                .filter(boundary__contains=artisan.location)
                .first()
            )
            artisan.save(update_fields=["region"])
            relinked += 1

        self.stdout.write(self.style.SUCCESS(
            f"Done: {CulturalRegion.objects.count()} regions, "
            f"{HeritageRoute.objects.count()} routes, "
            f"{len(ARTISANS + MORE_ARTISANS)} sample artisans "
            f"(replaced {deleted_artisans} old sample rows), "
            f"{relinked} other artisans kept and re-linked."
        ))
