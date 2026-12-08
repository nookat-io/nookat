import {
  Container,
  HardDrive,
  Layers,
  LucideIcon,
  Network,
  Settings,
} from 'lucide-react';

export interface NavigationItem {
  name: string;
  href: string;
  icon: LucideIcon;
}

export const NAVIGATION: NavigationItem[] = [
  { name: 'Containers', href: '/', icon: Container },
  { name: 'Images', href: '/images', icon: Layers },
  { name: 'Volumes', href: '/volumes', icon: HardDrive },
  { name: 'Networks', href: '/networks', icon: Network },
  { name: 'Settings', href: '/settings', icon: Settings },
];

export function pageNameOf(pathname: string): string | null {
  return NAVIGATION.find(item => item.href === pathname)?.name ?? null;
}
