# Where the pictures and models come from

Everything in `sky/`, `ground/`, `tree/`, `prop/`, `gorge/` and `city/` was made from assets by
[Poly Haven](https://polyhaven.com), released under **CC0** (public domain). No
credit is required; it is given gladly.

- **Skies**: misty_pines, lago_disola, spiaggia_di_mondello, and overcast_soil_puresky for the storms; over the city kloofendal_overcast_puresky by day and belfast_sunset_puresky at dusk and by night. The roofs, the hill, the dome, the steeple and the clock under them are this game's own houses, photographed from far off (`tools/bake-sky.mjs`, `tools/bake-sky.py`).
- **Ground**: dry_decay_leaves, rock_ground_02, aerial_beach_01, asphalt_02, coast_sand_rocks_02, mud_forest, gray_rocks, ganges_river_pebbles, mossy_cobblestone. Their heights are packed beside the colour, and the shadow every pebble throws was worked out from those.
- **Sidewalks and lanes**: short_bricks_floor, whose bricks were cut out one by one and laid again in running bond and in herringbone, and cobblestone_floor_08 (`tools/bake-streets.py`).
- **What lies and grows on it** (`ground/leaf_d.webp`, `ground/litter*`): fern_02, celandine_01, dandelion_01, periwinkle_plant, moss_01, grass_medium_01, namaqualand_stones_01, bark_debris_01, lambis_shell, dead_quiver_branch_01, dead_quiver_branch_02. The fallen leaves, mushroom, pebbles, paper and tins among them were drawn for this game.
- **The leaves that fall** (`ground/fall_d.webp`, `ground/fall_n.webp`): ten real ones, maple, oak, beech, birch and cherry, cut out of the 8K maps of forest_floor, stony_dirt_path and mud_forest, and the four of `ground/leaf_d.webp`. Colour, relief, roughness, and how much light comes through (`tools/bake-leaves.py`).
- **Trees** (`tree/`): fir_tree_01, pine_tree_01, fir_sapling_medium, pine_sapling_medium. Their boughs, their bark and whole trees from eight sides were photographed from the scans, and the shapes worked out from them, by `tools/trees/bake.mjs`
- **Rocks, logs, roots, plants, flowers, street things, crates, lifebuoy, concrete and cliff**: scans, simplified for phones
- **Walls and roofs of the houses** (`city/`): medieval_red_brick, yellow_brick, brick_wall_10, brick_wall_001, sandstone_blocks_08, painted_plaster_wall, exterior_wall_cladding_03, roof_slates_02, concrete_wall_008, box_profile_metal_sheet, painted_worn_brick, roof_slates_03, stone_brick_wall_001, brick_wall_09, white_planks_clean
- **Doors, shutters, rooms and shop windows** (`city/bits_*.webp`, `city/shops_d.webp`): modular_factory_facade, rollershutter_door, GothicCabinet_01, Sofa_01, sofa_02, brass_vase_01, ceramic_vase_01, potted_plant_01, chinese_cabinet, painted_wooden_cabinet, drawer_cabinet, side_table_01, dining_table, metal_office_desk, mid_century_lounge_chair, modern_arm_chair_01, wicker_basket_01, croissant, carrot_cake, strawberry_chocolate_cake, hamburger_buns, CashRegister_01, BarberShopChair_01, ornate_mirror_01, tea_set_01, brass_pot_01, vintage_oil_lamp, vintage_grandfather_clock_01, fishermans_hat, potted_plant_02, wood_shutter, wooden_crate_01, wooden_bucket_01, wooden_broom, wooden_hammer_01, handsaw_wood, adjustable_wrench, metal_toolbox, watering_can_metal_01. The railings, leaves, curtains, blinds and the signs over the shops were drawn for this game.
- **Light**: the same six skies' HDR originals, as small light maps (`sky/*_light.webp`)
- **Roughness and occlusion**: the same scans' own maps, packed beside their normals (`*_nor.webp`, `*_n.webp`)
- **The gorge of the waterfall** (`gorge/`): coastal_cliff_01, coastal_cliff_02, coastal_cliff_04, namaqualand_cliff_02, rock_face_01, rock_face_02 and mountainside, set into a wall that was made for this game; boulder_01, namaqualand_boulder_02, namaqualand_boulder_03 and namaqualand_boulder_04 among the fallen stones; marble_cliff_02, marble_cliff_03 and rock_face_03 for the grain of it. `tools/gorge/` puts them together and works out the light
- **Canoe**: wood_peeling_paint_weathered, wood_table_001

They were resized, colour-corrected and re-packed for this game.

`studio/` holds the large pictures for big computers, also Poly Haven, **CC0**. No phone downloads them.

- **Skies**: misty_pines, lago_disola and spiaggia_di_mondello again, the front part cut from the 8K originals (`tools/studio-art/sky.py`); the two over the city out of the same houses and the same 4K skies as the small ones (`tools/bake-sky.mjs`, `tools/bake-sky.py`).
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
