# Where the pictures and models come from

Everything in `sky/`, `ground/`, `tree/`, `prop/` and `gorge/` was made from assets by
[Poly Haven](https://polyhaven.com), released under **CC0** (public domain). No
credit is required; it is given gladly.

- **Skies**: misty_pines, lago_disola, spiaggia_di_mondello, potsdamer_platz, neuer_zollhof, and overcast_soil_puresky for the storms
- **Ground**: dry_decay_leaves, rock_ground_02, aerial_beach_01, asphalt_02, coast_sand_rocks_02, mud_forest, gray_rocks, ganges_river_pebbles, mossy_cobblestone. Their heights are packed beside the colour, and the shadow every pebble throws was worked out from those.
- **What lies and grows on it** (`ground/leaf_d.webp`, `ground/litter*`): fern_02, celandine_01, dandelion_01, periwinkle_plant, moss_01, grass_medium_01, namaqualand_stones_01, bark_debris_01, lambis_shell, dead_quiver_branch_01, dead_quiver_branch_02. The fallen leaves, mushroom, pebbles, paper and tins among them were drawn for this game.
- **The leaves that fall** (`ground/fall_d.webp`, `ground/fall_n.webp`): ten real ones, maple, oak, beech, birch and cherry, cut out of the 8K maps of forest_floor, stony_dirt_path and mud_forest, and the four of `ground/leaf_d.webp`. Colour, relief, roughness, and how much light comes through (`tools/bake-leaves.py`).
- **Trees** (`tree/`): fir_tree_01, pine_tree_01, fir_sapling_medium, pine_sapling_medium. Their boughs, their bark and whole trees from eight sides were photographed from the scans, and the shapes worked out from them, by `tools/trees/bake.mjs`
- **Rocks, logs, roots, plants, flowers, street things, crates, lifebuoy, facades, concrete and cliff**: scans, simplified for phones
- **Light**: the same six skies' HDR originals, as small light maps (`sky/*_light.webp`)
- **Roughness and occlusion**: the same scans' own maps, packed beside their normals (`*_nor.webp`, `*_n.webp`)
- **The gorge of the waterfall** (`gorge/`): coastal_cliff_01, coastal_cliff_02, coastal_cliff_04, namaqualand_cliff_02, rock_face_01, rock_face_02 and mountainside, set into a wall that was made for this game; boulder_01, namaqualand_boulder_02, namaqualand_boulder_03 and namaqualand_boulder_04 among the fallen stones; marble_cliff_02, marble_cliff_03 and rock_face_03 for the grain of it. `tools/gorge/` puts them together and works out the light
- **Canoe**: wood_peeling_paint_weathered, wood_table_001

They were resized, colour-corrected and re-packed for this game.

`studio/` holds the large pictures for big computers, also Poly Haven, **CC0**. No phone downloads them.

- **Skies**: the same five, the front part cut from the 8K originals. Every sign, shop name, number and poster in the two city skies was painted over (`tools/studio-art/sky.py`).
- **Ground**: dry_decay_leaves, rock_ground_02, asphalt_02, mud_forest, gray_rocks, ganges_river_pebbles and mossy_cobblestone again, from their 4K maps; sand_03 and the ripples of aerial_beach_01 for the beach; forrest_ground_01 for the moss (`tools/studio-art/ground.py`).

The car (`car/`) is this project's own work: `tools/car/bake.mjs` builds it from numbers, and nothing in it was downloaded.

The water of the waterfall (`falls.webp`: its ropes, its foam and its spray) is this project's own work too: `tools/bake-falls.py` works it out, and nothing in it was photographed or downloaded.

The cloud over its edge (`cloud.webp`, `cloud_s.webp`) is this project's own work as well: `tools/bake-clouds.py` grows it and sends light through it, and nothing in it was photographed or downloaded.

The three people in `people/` are made from the core assets of
[MakeHuman](http://www.makehumancommunity.org), which its team shares under
**CC0** (public domain): the base mesh and its shapes and expressions; the team's
own clothes male_casualsuit02, male_casualsuit05, shoes03 and shoes06; Eyelashes01,
eyebrow001 and Teeth_Base; and the heads and hands of three of the team's
skins. Nobody's contributed clothes or hair are in them. `tools/bake-people.py`
gave them faces of their own - nobody in particular - cut their clothes again and
let them hang, and made everything else: hair, caps, collars, the belt, knitting
and quilting.
The copy they were taken from dates from 2016 and still names the older licence.
The team made it CC0 in September 2020, for the base mesh, the shapes and the
clothes, however one came by them:
https://static.makehumancommunity.org/oldsite/faq/what_changed_regarding_the_license_in_2020.html
