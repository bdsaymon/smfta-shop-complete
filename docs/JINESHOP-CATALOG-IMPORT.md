# JineShop Catalog Import — MSFTA SHOP v9.3

Import migration: `supabase/migrations/20261207120000_jineshop_catalog_import.sql`

## Imported from publicly visible JineShop product pages

Checked on 2026-12-07:

- UniPin Voucher (BDT): https://jineshop.com/giftvoucher/71/unipin-voucher
- PUBG offer: https://jineshop.com/giftvoucher/129/Pubg-offer

### UniPin Voucher (BDT)

| Package | Listed price |
|---|---:|
| 25 Diamond Code | ৳23 |
| 50 Diamond Code | ৳36 |
| 115 Diamond Code | ৳78 |
| 240 Diamond Code | ৳158 |
| 610 Diamond Code | ৳400 |
| 1240 Diamond Code | ৳800 |
| 2530 Diamond Code | ৳1,600 |
| Weekly Code | ৳155 |
| Monthly Code | ৳775 |

The public product page states that the voucher is for BD server only and describes separate redemption flows for UPBD and BDMB codes.

### PUBG Mobile UC (added as an inactive review item; the public channel says PUBG UC moved to KhelaStore, so the old JineShop listing must not be sold until rechecked)

| Package | Listed price |
|---|---:|
| 325 UC | ৳500 |
| 660 UC | ৳1,000 |
| 1800 UC | ৳2,500 |
| 3850 UC | ৳5,000 |
| 8100 UC | ৳9,500 |

The public product page requires login to purchase. Availability, delivery method and final checkout amount must be confirmed by the shop owner before accepting orders.

## Historical promotions — inactive

The following items were seen in JineShop channel history, not confirmed as currently redeemable on 2026-12-07:

- `SISTER25`: historical +25 Diamond promotion; one-per-customer and daily-cap terms were mentioned in the channel post.
- Free Fire Weekly: historical ৳148 offer, with ৳158 stated as the regular price.

Both are inserted into `offers` with `status = 'inactive'`. The weekly product is also inserted with `status = 'inactive'` and zero stock. They do not appear as live offers/products until an admin explicitly verifies and activates them.

## Asset handling

No JineShop logo, proprietary product artwork, private API, account data or restricted content is copied. Product cards use existing MSFTA SHOP assets:

- `/images/products/pubg-uc.webp`
- `/images/products/ff-unipin.webp`
- `/images/products/ff-weekly-lite.webp`

`src/lib/storage-url.ts` now preserves `/images/...` paths so bundled Vite public assets are served from the storefront instead of being incorrectly rewritten to Supabase Storage.

## Important coverage limitation

JineShop's homepage did not expose a readable complete catalog through the available public page view. Only the two product pages above exposed package-level prices. Therefore this import is a verified partial catalog, not a claim that every JineShop product has been captured. Do not invent missing prices or activate historical offers without checking the live product page / owner-provided catalog export.


## Product migration notice

JineShop's public Telegram channel says subscriptions, TikTok Coin and some services moved to KhelaStore, and later directs PUBG UC customers to KhelaStore. For that reason, the old JineShop PUBG page is imported as inactive with zero stock. The existing MSFTA SHOP `pubg-uc` product is left untouched. Only activate the imported item if the owner confirms JineShop still fulfills it.


## Apply the database import

From the project root, after linking the intended Supabase project, apply pending migrations with:

```bash
npx supabase db push
```

The frontend ZIP alone does not mutate a live Supabase database. The migration must be applied to the correct Supabase project before the imported catalog appears on the storefront.
