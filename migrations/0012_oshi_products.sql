-- Six Oshi Dropshipping products (oshidropship.com/catelog/product/<code>), added by hand on 2026-12-09.
-- supplier_sku is the Oshi product code (the number in the catalog link); the Oshi SKU is noted on each row.
-- cost = Oshi's dropship price on 2026-12-09; price = cost + profit policy (src/lib/pricing.ts), ending in 9;
-- compare_at = wasPriceFor(price). Stock is Oshi's stock on the same day.
--
-- MEDIA NEEDED: these rows have no photos or video. They are added hidden (published = 0) so customers never see a
-- product without photos. Add photos/video in /admin/products/<slug>, then tick Published.
-- INSERT OR IGNORE: running this again (or after the products were edited in the admin) changes nothing.

INSERT OR IGNORE INTO products
  (slug, name, category, supplier, supplier_sku, cost, price, compare_at, stock, description, highlights, tags, scroll3d, published, created_at, updated_at)
VALUES
  -- Oshi 7677, SKU FXDQOZ7035666111
  ('oil-spray-bottle-100ml-stainless-steel-glass', '100ml Oil Spray Bottle – Stainless Steel & Glass Olive Oil Mister',
   'home-kitchen', 'oshi', '7677', 242, 549, 999, 17,
   'A small food-grade glass oil mister with a stainless steel spray head. One light press gives an even, fine mist of olive oil, vegetable oil, vinegar or soy sauce, so you use far less oil when cooking, frying, baking or at a BBQ. Light and easy to carry. Rinse with hot water and dry before first use.',
   '["Fine, even mist – use less oil","Food-grade glass bottle, stainless steel head","Anti-slip press button","For oil, vinegar or soy sauce","100ml, light and portable"]',
   '["new"]', 0, 0, '2026-12-09T10:00:00.000Z', '2026-12-09T10:00:00.000Z'),

  -- Oshi 7788, SKU KFTMCU1825682218
  ('velvet-glass-ring-earring-jewelry-display-box', 'Velvet Glass Ring & Earring Jewelry Display Box',
   'fashion', 'oshi', '7788', 688, 1189, 2199, 17,
   'Turn your rings, stud earrings and cufflinks into a neat little showcase. The clear glass lid lets you see every piece without opening the box, so matching jewellery to your outfit is quick, while the soft velvet inside keeps everything safe from dust and moisture.',
   '["Clear glass lid – see everything at a glance","Soft velvet lining","For rings, studs and cufflinks","Keeps jewellery dust-free"]',
   '["new"]', 0, 0, '2026-12-09T10:00:01.000Z', '2026-12-09T10:00:01.000Z'),

  -- Oshi 7525, SKU EIXPBE3488858011
  ('500ml-timeline-motivational-water-bottle', '500ml Transparent Timeline Bottle – Motivational Water Bottle with Time Markers',
   'health-fitness', 'oshi', '7525', 419, 819, 1499, 18,
   'Most people only notice they are dehydrated when they feel tired or get a headache. This 500ml bottle has time markers printed on the side that show how much you should have drunk by 10 AM, 12 PM and onwards, so staying hydrated through the work or school day becomes an easy habit.',
   '["Time markers keep you on track","500ml clear bottle","Great for office, school and gym","Builds a daily water habit"]',
   '["new"]', 0, 0, '2026-12-09T10:00:02.000Z', '2026-12-09T10:00:02.000Z'),

  -- Oshi 7337, SKU BJOMFX3040303187
  ('luxury-leather-jewellery-box-travel-organizer-mirror', 'Luxury Leather Jewellery Box – Portable Travel Organizer with Mirror',
   'fashion', 'oshi', '7337', 314, 619, 1199, 20,
   'A slim, light leather jewellery organizer made for travel. It fits in a handbag or carry-on yet holds a week of jewellery, with separate sections so fine chains never tangle with chunky rings, a built-in mirror, and a secure fastening that keeps everything cushioned on the move.',
   '["Slim and travel-friendly","Separate sections – no tangled chains","Built-in mirror","Secure fastening"]',
   '["new"]', 0, 0, '2026-12-09T10:00:03.000Z', '2026-12-09T10:00:03.000Z'),

  -- Oshi 6773, SKU AEMLMQ1607646268
  ('narrow-shoe-rack-multi-organizer-diy-storage-cabinet', 'New Lock Narrow Shoe Rack Multi Organizer – Space Saving DIY Storage Cabinet',
   'home-kitchen', 'oshi', '6773', 1028, 1829, 3299, 17,
   'A slim, vertical shoe rack for small flats and narrow entrances. It stores many pairs in a fraction of the floor space of a bulky rack, and fits behind a door, in a hallway or in a bedroom corner. The lock joints hold each tier firmly, so the DIY cabinet stays stable once built.',
   '["Narrow, space-saving design","Lock joints for a stable build","Fits hallways, corners and behind doors","Easy DIY assembly"]',
   '["new"]', 0, 0, '2026-12-09T10:00:04.000Z', '2026-12-09T10:00:04.000Z'),

  -- Oshi 6771, SKU ORNRFL9317467274
  ('borosilicate-glass-water-bottle-transparent', 'Borosilicate Glass Water Bottle – Transparent Bottle for Home, Office, Gym & Travel',
   'home-kitchen', 'oshi', '6771', 314, 619, 1199, 20,
   'A stylish clear water bottle made of heat-resistant borosilicate glass, so water tastes pure with no plastic smell. Its slim shape fits car cup holders and gym bags, and the leak-proof cap makes it easy to carry at home, at the office, at the gym or on a picnic.',
   '["Heat-resistant borosilicate glass","No plastic taste or smell","Leak-proof cap","Slim – fits cup holders and bags"]',
   '["new"]', 0, 0, '2026-12-09T10:00:05.000Z', '2026-12-09T10:00:05.000Z');
