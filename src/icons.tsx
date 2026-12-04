import type { CSSProperties } from 'react';
import {
  AlarmClock,
  ArrowLeftRight,
  Award,
  Baby,
  BadgePercent,
  Banknote,
  Beer,
  BookOpen,
  Briefcase,
  Building2,
  Bus,
  CalendarClock,
  Car,
  CarTaxiFront,
  Clapperboard,
  Coffee,
  Cog,
  Coins,
  Cookie,
  CreditCard,
  Droplet,
  Dumbbell,
  Ellipsis,
  FerrisWheel,
  Flame,
  Footprints,
  Fuel,
  Gamepad2,
  Gift,
  HandCoins,
  GraduationCap,
  HandHeart,
  Heart,
  HeartHandshake,
  HeartPulse,
  Hotel,
  House,
  KeyRound,
  Landmark,
  Laptop,
  MonitorPlay,
  Package,
  Palette,
  PartyPopper,
  PawPrint,
  Percent,
  PiggyBank,
  Pill,
  Plane,
  Receipt,
  RotateCcw,
  School,
  Scissors,
  ShieldCheck,
  Shirt,
  ShoppingBag,
  ShoppingBasket,
  Smartphone,
  Sofa,
  Sparkles,
  SquareParking,
  Stethoscope,
  Tag,
  Ticket,
  TrendingUp,
  Tv,
  Umbrella,
  UserRound,
  Users,
  Utensils,
  UtensilsCrossed,
  Volleyball,
  Wifi,
  Wine,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import type { SourceKind } from './types';

export interface IconStyle {
  Icon: LucideIcon;
  color: string;
}

const CATEGORY_ICONS: Record<string, IconStyle> = {
  food: { Icon: Utensils, color: '#f2994a' },
  bills: { Icon: Receipt, color: '#2f80ed' },
  housing: { Icon: House, color: '#8d6e63' },
  transport: { Icon: Car, color: '#00a3a3' },
  shopping: { Icon: ShoppingBag, color: '#e84393' },
  entertainment: { Icon: Gamepad2, color: '#9b51e0' },
  travel: { Icon: Plane, color: '#0097e6' },
  health: { Icon: HeartPulse, color: '#eb5757' },
  education: { Icon: GraduationCap, color: '#3f51b5' },
  family: { Icon: Users, color: '#27ae60' },
  friends: { Icon: Heart, color: '#ff6b81' },
  gifts: { Icon: Gift, color: '#d35400' },
  insurance: { Icon: ShieldCheck, color: '#16a085' },
  investment: { Icon: TrendingUp, color: '#2e7d32' },
  fees: { Icon: BadgePercent, color: '#7f8c8d' },
  other: { Icon: Ellipsis, color: '#95a5a6' },
  salary: { Icon: Briefcase, color: '#0a7d5a' },
  bonus: { Icon: Award, color: '#f1c40f' },
  interest: { Icon: PiggyBank, color: '#e67e9f' },
  cashback: { Icon: RotateCcw, color: '#00a8a8' },
  selling: { Icon: Tag, color: '#f39c12' },
  gifted: { Icon: HandCoins, color: '#e74c3c' },
  other_income: { Icon: Coins, color: '#27ae60' },
};

/** Icons for the built-in subcategories; custom ones use their parent's icon. */
const SUBCATEGORY_ICONS: Record<string, LucideIcon> = {
  'food.groceries': ShoppingBasket,
  'food.eating_out': UtensilsCrossed,
  'food.coffee': Coffee,
  'food.snacks': Cookie,
  'bills.electricity': Zap,
  'bills.water': Droplet,
  'bills.internet': Wifi,
  'bills.phone': Smartphone,
  'bills.gas': Flame,
  'bills.streaming': Tv,
  'housing.rent': KeyRound,
  'housing.management_fee': Building2,
  'housing.repair': Wrench,
  'housing.household': Sofa,
  'transport.fuel': Fuel,
  'transport.ride_hailing': CarTaxiFront,
  'transport.parking': SquareParking,
  'transport.maintenance': Cog,
  'transport.tickets': Bus,
  'shopping.clothes': Shirt,
  'shopping.shoes': Footprints,
  'shopping.electronics': Laptop,
  'shopping.cosmetics': Sparkles,
  'shopping.personal': Package,
  'entertainment.movies': Clapperboard,
  'entertainment.games': Gamepad2,
  'entertainment.sports': Volleyball,
  'entertainment.hobbies': Palette,
  'travel.flights': Ticket,
  'travel.hotel': Hotel,
  'travel.food': UtensilsCrossed,
  'travel.activities': FerrisWheel,
  'health.doctor': Stethoscope,
  'health.medicine': Pill,
  'health.gym': Dumbbell,
  'health.beauty': Scissors,
  'education.tuition': School,
  'education.books': BookOpen,
  'education.courses': MonitorPlay,
  'family.parents': HeartHandshake,
  'family.children': Baby,
  'family.pets': PawPrint,
  'friends.dating': Wine,
  'friends.parties': Beer,
  'gifts.presents': Gift,
  'gifts.ceremonies': PartyPopper,
  'gifts.charity': HandHeart,
  'insurance.health': HeartPulse,
  'insurance.life': Umbrella,
  'insurance.vehicle': Car,
  'fees.bank': Landmark,
  'fees.paylater': CalendarClock,
  'fees.late': AlarmClock,
  'fees.interest': Percent,
};

const FALLBACK: IconStyle = { Icon: Ellipsis, color: '#95a5a6' };

export const TRANSFER_ICON: IconStyle = { Icon: ArrowLeftRight, color: '#607d8b' };

const SOURCE_KIND_ICONS: Record<SourceKind, IconStyle> = {
  cash: { Icon: Banknote, color: '#27ae60' },
  bank: { Icon: Landmark, color: '#2f80ed' },
  ewallet: { Icon: Smartphone, color: '#c2185b' },
  savings: { Icon: PiggyBank, color: '#e67e9f' },
  investment: { Icon: TrendingUp, color: '#2e7d32' },
  credit_card: { Icon: CreditCard, color: '#6c5ce7' },
  paylater: { Icon: CalendarClock, color: '#e17055' },
  person: { Icon: UserRound, color: '#00897b' },
};

/** Icon of a top-level category; pass parentCategoryId(...) for subcategories. */
export function categoryIcon(categoryId: string): IconStyle {
  return CATEGORY_ICONS[categoryId] ?? FALLBACK;
}

/** Subcategory icon in its parent's colour. */
export function subcategoryIcon(subcategoryId: string, parentId: string): IconStyle {
  const parent = categoryIcon(parentId);
  return { Icon: SUBCATEGORY_ICONS[subcategoryId] ?? parent.Icon, color: parent.color };
}

export function sourceKindIcon(kind: SourceKind): IconStyle {
  return SOURCE_KIND_ICONS[kind];
}

/** Coloured circle with a white icon, like the category badges in finance apps. */
export function IconBadge({ style, size = 36 }: { style: IconStyle; size?: number }) {
  const { Icon, color } = style;
  return (
    <span
      className="icon-badge"
      style={{ '--c': color, width: size, height: size } as CSSProperties}
      aria-hidden="true"
    >
      <Icon size={Math.round(size * 0.55)} strokeWidth={2} />
    </span>
  );
}
