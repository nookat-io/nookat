import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { useConfig } from '../../hooks/use-config';
import { NAVIGATION } from './navigation';
import { UpdateNotice } from './update-notice';

export function Sidebar() {
  const { config, updateSidebarCollapsed } = useConfig();
  const [isSaving, setIsSaving] = useState(false);
  const location = useLocation();
  const collapsed = config?.sidebar_collapsed ?? false;

  const handleToggleCollapsed = async () => {
    if (isSaving) {
      return;
    }

    setIsSaving(true);

    try {
      await updateSidebarCollapsed(!collapsed);
    } catch (error) {
      console.error('Failed to persist sidebar state:', error);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className={cn(
        'flex flex-col border-r bg-card transition-all duration-200 select-none',
        collapsed ? 'w-20' : 'w-64'
      )}
    >
      <div className="flex items-center justify-between px-6 py-4 border-b">
        {!collapsed && (
          <div className="flex items-center space-x-2">
            <img
              src="/logo.png"
              alt="Nookat Logo"
              className="h-8 w-8"
              draggable="false"
            />
            <span className="font-bold text-lg" draggable="false">
              Nookat
            </span>
          </div>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={handleToggleCollapsed}
          disabled={isSaving}
          aria-busy={isSaving}
          aria-pressed={!collapsed}
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          draggable="false"
        >
          {collapsed ? (
            <ChevronRight className="h-4 w-4" />
          ) : (
            <ChevronLeft className="h-4 w-4" />
          )}
        </Button>
      </div>

      <nav className="flex flex-1 flex-col gap-1 p-4">
        {NAVIGATION.map(item => {
          const isActive = location.pathname === item.href;
          return (
            <Link
              key={item.name}
              to={item.href}
              draggable="false"
              aria-current={isActive ? 'page' : undefined}
              aria-label={collapsed ? item.name : undefined}
              title={collapsed ? item.name : undefined}
              className={cn(
                'flex items-center px-3 py-2 rounded-lg font-medium transition-colors select-none',
                isActive
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent'
              )}
            >
              <item.icon className="h-5 w-5" aria-hidden="true" />
              {!collapsed && <span className="ml-3">{item.name}</span>}
            </Link>
          );
        })}
      </nav>

      <UpdateNotice collapsed={collapsed} />
    </div>
  );
}
