// Central place for store-wide settings. Change these before launch.
export const store = {
  name: "CartWhim",
  tagline: "Everything you want, on a whim.",
  // The live address. Change NEXT_PUBLIC_SITE_DOMAIN (or this fallback) once a custom domain like cartwhim.pk points here.
  domain: process.env.NEXT_PUBLIC_SITE_DOMAIN || "cartwhim.hamza-web.workers.dev",
  // Replace with your real WhatsApp Business number (international format, no +).
  whatsappNumber: "923249526670",
  whatsappDisplay: "0324-9526670",
  supportEmail: "support@cartwhim.pk",
  supportPhone: "0326-5477808",
  shipping: {
    flatFee: 199,
    freeOver: 2999,
    deliveryDays: "3 to 5 working days",
  },
  returnDays: 7,
};

export const pakistanCities = [
  "Karachi",
  "Lahore",
  "Islamabad",
  "Rawalpindi",
  "Faisalabad",
  "Multan",
  "Peshawar",
  "Quetta",
  "Sialkot",
  "Gujranwala",
  "Hyderabad",
  "Bahawalpur",
  "Sargodha",
  "Sukkur",
  "Abbottabad",
  "Mardan",
  "Sahiwal",
  "Gujrat",
  "Rahim Yar Khan",
  "Sheikhupura",
  "Jhelum",
  "Larkana",
  "Dera Ghazi Khan",
  "Mirpur (AJK)",
  "Muzaffarabad",
  "Other",
];

export function shippingFor(subtotal: number): number {
  if (subtotal === 0) return 0;
  return subtotal >= store.shipping.freeOver ? 0 : store.shipping.flatFee;
}
