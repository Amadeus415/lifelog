import {
  Anchor, Axe, Backpack, Bike, Binoculars, Briefcase, Camera, Car, CloudRain, Coffee, Compass, Crosshair, Dumbbell,
  Fish, Flame, Folder, Footprints, Gem, Glasses, Headphones, House, Kayak, Leaf, Luggage, Map as MapIcon, Moon,
  Mountain, Package, Plane, Sailboat, Shirt, Snowflake, Sparkles, Sun, Target, Tent, Trees, Umbrella, Watch, Waves,
  Wrench, type LucideIcon,
} from 'lucide-react';

/** The icons a section can use. Names are what the API stores. */
export const SECTION_ICONS: Record<string, LucideIcon> = {
  folder: Folder, shirt: Shirt, briefcase: Briefcase, sparkles: Sparkles, footprints: Footprints, watch: Watch,
  glasses: Glasses, gem: Gem, umbrella: Umbrella, mountain: Mountain, backpack: Backpack, tent: Tent, trees: Trees,
  leaf: Leaf, flame: Flame, compass: Compass, map: MapIcon, crosshair: Crosshair, target: Target,
  binoculars: Binoculars, axe: Axe, fish: Fish, waves: Waves, anchor: Anchor, sailboat: Sailboat, kayak: Kayak,
  bike: Bike, dumbbell: Dumbbell, snowflake: Snowflake, 'cloud-rain': CloudRain, sun: Sun, moon: Moon, plane: Plane,
  luggage: Luggage, car: Car, house: House, coffee: Coffee, camera: Camera, headphones: Headphones, wrench: Wrench,
  package: Package,
};

export const sectionIcon = (name: string): LucideIcon => SECTION_ICONS[name] ?? Folder;

export const SECTION_COLORS = [
  '#20808D', '#2B7A9E', '#3B6E8C', '#5B6C9A', '#7C5A8A', '#A0526B', '#C25943', '#B56B3D', '#A8842C', '#6E7F3A',
  '#3F7D58', '#2E6F63', '#6B5B45', '#5F6B6B',
];
