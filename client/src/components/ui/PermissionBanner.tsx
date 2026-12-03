const messages = {
  discover: 'Schema discovery requires a discover grant on this database',
  query: 'Running queries requires a query grant on this database',
  export: 'CSV export requires an export grant on this database',
  manage: 'This action requires workspace admin or manage access',
};

export function PermissionBanner({ action }: { action: keyof typeof messages }) {
  return <div className="permission-banner">{messages[action]}</div>;
}
