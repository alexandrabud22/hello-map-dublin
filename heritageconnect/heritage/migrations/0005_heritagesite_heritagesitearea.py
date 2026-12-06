import django.contrib.gis.db.models.fields
from django.db import migrations, models

class Migration(migrations.Migration):

    dependencies = [
        ("heritage", "0004_region_multipolygon_and_indexes"),
    ]

    operations = [
        migrations.CreateModel(
            name="HeritageSite",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("osm_type", models.CharField(max_length=10)),
                ("osm_id", models.BigIntegerField()),
                ("name", models.CharField(max_length=200)),
                ("category", models.CharField(
                    choices=[
                        ("MUSEUM", "Museum"),
                        ("GALLERY", "Gallery"),
                        ("MONUMENT", "Monument"),
                        ("MEMORIAL", "Memorial"),
                        ("CASTLE", "Castle"),
                        ("CHURCH", "Historic church"),
                        ("ARCHAEOLOGY", "Archaeological site"),
                        ("RUINS", "Ruins"),
                        ("BUILDING", "Historic building"),
                        ("OTHER", "Historic place"),
                    ],
                    default="OTHER",
                    max_length=20,
                )),
                ("location", django.contrib.gis.db.models.fields.PointField(srid=4326)),
                ("website", models.CharField(blank=True, max_length=300)),
                ("wikipedia", models.CharField(blank=True, max_length=200)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={
                "constraints": [
                    models.UniqueConstraint(fields=("osm_type", "osm_id"), name="unique_osm_element"),
                ],
                "indexes": [
                    models.Index(fields=["category"], name="heritage_site_category_idx"),
                ],
            },
        ),
        migrations.CreateModel(
            name="HeritageSiteArea",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("area", django.contrib.gis.db.models.fields.PolygonField(srid=4326)),
                ("site_count", models.IntegerField(default=0)),
                ("fetched_at", models.DateTimeField()),
            ],
        ),
    ]
