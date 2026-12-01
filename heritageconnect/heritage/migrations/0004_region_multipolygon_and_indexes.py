import django.contrib.gis.db.models.fields
from django.db import migrations, models

class Migration(migrations.Migration):

    dependencies = [
        ("heritage", "0003_geography_spatial_indexes"),
    ]

    operations = [
        # Turn each saved Polygon into a MultiPolygon with ST_Multi,
        # so the existing regions are kept.
        migrations.SeparateDatabaseAndState(
            database_operations=[
                migrations.RunSQL(
                    sql=(
                        "ALTER TABLE heritage_culturalregion "
                        "ALTER COLUMN boundary TYPE geometry(MultiPolygon, 4326) "
                        "USING ST_Multi(boundary);"
                    ),
                    reverse_sql=(
                        "ALTER TABLE heritage_culturalregion "
                        "ALTER COLUMN boundary TYPE geometry(Polygon, 4326) "
                        "USING ST_GeometryN(boundary, 1);"
                    ),
                ),
            ],
            state_operations=[
                migrations.AlterField(
                    model_name="culturalregion",
                    name="boundary",
                    field=django.contrib.gis.db.models.fields.MultiPolygonField(
                        srid=4326
                    ),
                ),
            ],
        ),
        # Normal indexes for the filters used on the map.
        migrations.AddIndex(
            model_name="artisanlocation",
            index=models.Index(fields=["craft_type"], name="artisan_craft_type_idx"),
        ),
        migrations.AddIndex(
            model_name="heritageroute",
            index=models.Index(fields=["route_type"], name="route_type_idx"),
        ),
    ]
