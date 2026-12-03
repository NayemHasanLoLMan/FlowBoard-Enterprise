// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getPermissions } from '../constants/rbac';
import { getInitialData } from '../data/seed';
import { ProjectDocsTab } from './project/ProjectDocsTab';
import { ProjectResourcesTab } from './project/ProjectResourcesTab';
import { PortfolioDashboard } from './views/PortfolioDashboard';

describe('UI Security & Rendering Components', () => {
  it('masks hourly rates in ProjectResourcesTab for Viewer role', () => {
    const data = getInitialData();
    const viewerPerms = getPermissions('viewer');
    render(
      <ProjectResourcesTab
        project={data.projects[0]}
        allProjects={data.projects}
        users={data.users}
        perms={viewerPerms}
        onUpdateTimeLogStatus={vi.fn()}
      />
    );
    expect(screen.queryByText(/\/hr/i)).not.toBeInTheDocument();
  });

  it('masks portfolio budget numbers in PortfolioDashboard for Viewer role', () => {
    const data = getInitialData();
    const viewerPerms = getPermissions('viewer');
    render(
      <PortfolioDashboard
        projects={[data.projects[0]]}
        users={data.users}
        auditLog={[]}
        perms={viewerPerms}
        onSelectProject={vi.fn()}
        onToast={vi.fn()}
      />
    );
    expect(screen.getByText('Restricted')).toBeInTheDocument();
    expect(screen.queryByText(/Burn:/i)).not.toBeInTheDocument();
  });

  it('renders ordered lists and blocks javascript: links safely in ProjectDocsTab', () => {
    const data = getInitialData();
    const project = {
      ...data.projects[0],
      docs: [
        {
          ...data.projects[0].docs[0],
          content: '# Safe Doc\n\n1. First step\n2. [Click](javascript:alert(1)) and [Safe](https://example.com)',
        },
      ],
    };
    render(
      <ProjectDocsTab
        project={project}
        users={data.users}
        perms={getPermissions('viewer')}
        onCreateDoc={vi.fn()}
        onUpdateDoc={vi.fn()}
        onRestoreVersion={vi.fn()}
        onDeleteDoc={vi.fn()}
      />
    );
    expect(screen.getByText('First step')).toBeInTheDocument();
    const safeLink = screen.getByRole('link', { name: 'Safe' });
    expect(safeLink).toHaveAttribute('href', 'https://example.com');
    expect(screen.queryByRole('link', { name: 'Click' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit/i })).not.toBeInTheDocument();
  });
});
