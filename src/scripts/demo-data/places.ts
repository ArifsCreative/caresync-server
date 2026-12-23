import type { Clinic } from "../../modules/clinics/clinic.model.js";
import type { Department } from "../../modules/departments/department.model.js";

export const departments: Omit<Department, "order">[] = [
  {
    slug: "cardiology",
    name: "Cardiology",
    specialist: "Cardiologist",
    description: "Heart and blood vessel care, from blood pressure checks to follow-up after a heart attack.",
    conditions: ["Chest pain", "High blood pressure", "Irregular heartbeat", "Heart failure", "High cholesterol"],
  },
  {
    slug: "neurology",
    name: "Neurology",
    specialist: "Neurologist",
    description: "Care for the brain, spine and nerves, including headaches, seizures and stroke recovery.",
    conditions: ["Migraine", "Epilepsy", "Stroke recovery", "Numbness", "Memory loss"],
  },
  {
    slug: "pediatrics",
    name: "Pediatrics",
    specialist: "Pediatrician",
    description: "Care for newborns, children and teenagers, including growth checks and vaccination advice.",
    conditions: ["Child fever", "Childhood asthma", "Vaccination", "Newborn care", "Growth concerns"],
  },
  {
    slug: "dermatology",
    name: "Dermatology",
    specialist: "Dermatologist",
    description: "Care for skin, hair and nails, from acne and eczema to checking a mole that has changed.",
    conditions: ["Acne", "Eczema", "Skin allergy", "Hair loss", "Fungal infection"],
  },
  {
    slug: "orthopedics",
    name: "Orthopedics",
    specialist: "Orthopedic Surgeon",
    description: "Care for bones, joints and muscles, including fractures, sports injuries and arthritis.",
    conditions: ["Back pain", "Knee pain", "Bone fracture", "Arthritis", "Sports injury"],
  },
  {
    slug: "general-medicine",
    name: "General Medicine",
    specialist: "Medicine Specialist",
    description: "The place to start when you are not sure who to see, and for long-term conditions.",
    conditions: ["Fever", "Diabetes", "Cough and cold", "Stomach pain", "Tiredness"],
  },
];

export const clinics: Clinic[] = [
  {
    slug: "shapla-heart-and-medicine",
    name: "Shapla Heart & Medicine Centre",
    city: "Dhaka",
    address: "Road 8, Dhanmondi, Dhaka",
    description: "Heart care and general medicine, with ECG and echo on the same floor as the consultation rooms.",
  },
  {
    slug: "gulshan-lake-specialist",
    name: "Gulshan Lake Specialist Clinic",
    city: "Dhaka",
    address: "Avenue 11, Gulshan 2, Dhaka",
    description: "Evening consultations across six departments, planned around office hours.",
  },
  {
    slug: "uttara-family-care",
    name: "Uttara Family Care",
    city: "Dhaka",
    address: "Sector 7, Uttara, Dhaka",
    description: "A neighbourhood clinic for children and parents, with a separate waiting room for newborns.",
  },
  {
    slug: "karnaphuli-specialist",
    name: "Karnaphuli Specialist Centre",
    city: "Chattogram",
    address: "O. R. Nizam Road, Chattogram",
    description: "Specialists in nerves, bones and skin, with X-ray and physiotherapy in the same building.",
  },
  {
    slug: "agrabad-community-health",
    name: "Agrabad Community Health",
    city: "Chattogram",
    address: "Sheikh Mujib Road, Agrabad, Chattogram",
    description: "Day-to-day medicine and child health close to the port and the business district.",
  },
  {
    slug: "surma-valley-clinic",
    name: "Surma Valley Clinic",
    city: "Sylhet",
    address: "Zindabazar, Sylhet",
    description: "Specialist visits for Sylhet and the tea garden towns, with online follow-ups for distant patients.",
  },
  {
    slug: "padma-care-centre",
    name: "Padma Care Centre",
    city: "Rajshahi",
    address: "Laxmipur, Rajshahi",
    description: "Heart, bone and general medicine clinics serving the north-west.",
  },
  {
    slug: "rupsha-medical-point",
    name: "Rupsha Medical Point",
    city: "Khulna",
    address: "Khan Jahan Ali Road, Khulna",
    description: "Skin, child health and general medicine for Khulna and the south-west.",
  },
];
