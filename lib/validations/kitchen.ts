// Limits for the free-text kitchen fields. Used by the forms (maxLength) and enforced by the actions.
export const KITCHEN_LIMITS = {
  name: 100,
  meal: 200,
  time: 50,
  contact: 30,
  location: 150,
  access: 300,
} as const;

export type KitchenFieldName =
  | "nameAr" | "nameEn" | "mealAr" | "mealEn" | "timeAr" | "timeEn"
  | "contact" | "locationAr" | "locationEn" | "accessAr" | "accessEn";

export const KITCHEN_FIELD_LIMITS: Record<KitchenFieldName, number> = {
  nameAr: KITCHEN_LIMITS.name,
  nameEn: KITCHEN_LIMITS.name,
  mealAr: KITCHEN_LIMITS.meal,
  mealEn: KITCHEN_LIMITS.meal,
  timeAr: KITCHEN_LIMITS.time,
  timeEn: KITCHEN_LIMITS.time,
  contact: KITCHEN_LIMITS.contact,
  locationAr: KITCHEN_LIMITS.location,
  locationEn: KITCHEN_LIMITS.location,
  accessAr: KITCHEN_LIMITS.access,
  accessEn: KITCHEN_LIMITS.access,
};

// Stored when an organiser leaves the contact empty; not a number anyone can call.
export const NO_CONTACT = "No Contact";
