// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getPermissions } from '../constants/rbac';
import { getInitialData } from '../data/seed';
import { ProjectDocsTab } from './project/ProjectDocsTab';
import { ProjectOverviewTab } from './project/ProjectOverviewTab';
import { ProjectResourcesTab } from './project/ProjectResourcesTab';
import { PortfolioDashboard } from './views/PortfolioDashboard';
import { ProductOverviewPage } from './views/ProductOverviewPage';
import { getProjectFinancials } from '../utils/financials';

describe('UI Security & Rendering Components', () => {
  afterEach(() => cleanup());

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

  it('renders ProjectOverviewTab Control Panel sections and enforces RBAC on Quick Actions and Budget', () => {
    const data = getInitialData();
    const project = data.projects[0];
    const fin = getProjectFinancials(project, data.users);

    const { unmount } = render(
      <ProjectOverviewTab
        project={project}
        users={data.users}
        auditLog={data.auditLog}
        financials={fin}
        perms={getPermissions('admin')}
        onToggleMilestone={vi.fn()}
        onAddMilestone={vi.fn()}
        onDeleteMilestone={vi.fn()}
        onUpdateHealth={vi.fn()}
        onCreateSprint={vi.fn()}
        onUpdateSprintStatus={vi.fn()}
        onQuickAction={vi.fn()}
      />
    );
    expect(screen.getByText(/Overall Delivery Progress/i)).toBeInTheDocument();
    expect(screen.getByText(/Attention Required/i)).toBeInTheDocument();
    expect(screen.getByText(/Coming Up Next/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Create Task/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Upload Document/i })).toBeInTheDocument();
    expect(screen.getByText(/Budget & EVM CPI/i)).toBeInTheDocument();
    unmount();

    // Viewer must NOT see Budget/EVM or write Quick Actions
    render(
      <ProjectOverviewTab
        project={project}
        users={data.users}
        auditLog={data.auditLog}
        financials={fin}
        perms={getPermissions('viewer')}
        onToggleMilestone={vi.fn()}
        onAddMilestone={vi.fn()}
        onDeleteMilestone={vi.fn()}
        onUpdateHealth={vi.fn()}
        onCreateSprint={vi.fn()}
        onUpdateSprintStatus={vi.fn()}
        onQuickAction={vi.fn()}
      />
    );
    expect(screen.queryByText(/Budget & EVM CPI/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Create Task/i })).not.toBeInTheDocument();
  });

  it('renders Claude-style ProductOverviewPage with interactive showcase tabs, role explorer, and auth triggers', () => {
    const onOpenAuth = vi.fn();
    render(
      <ProductOverviewPage
        theme="dark"
        onToggleTheme={vi.fn()}
        allowDemoLogin={false}
        allowPublicRegistration={true}
        demoUsers={[]}
        onDemoLogin={vi.fn()}
        onOpenAuth={onOpenAuth}
      />
    );
    expect(screen.getByText(/Your delivery workspace for ambitious engineering teams/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Release gate/i }));
    expect(screen.getByText(/Automated Release-Readiness Gate/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Client portal/i }));
    expect(screen.getByText(/Strict zero-leak projection/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Client stakeholders/i }));
    expect(screen.getByText(/Share live progress without leaking internals/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Create free workspace/i }));
    expect(onOpenAuth).toHaveBeenCalledWith('register');
    expect(screen.queryByRole('button', { name: /Toggle language/i })).not.toBeInTheDocument();
  });

  it('hides duplicate Sign in button on ProductOverviewPage when public registration is disabled', () => {
    const view = render(
      <ProductOverviewPage
        theme="light"
        onToggleTheme={vi.fn()}
        allowDemoLogin={false}
        allowPublicRegistration={false}
        demoUsers={[]}
        onDemoLogin={vi.fn()}
        onOpenAuth={vi.fn()}
      />
    );
    expect(view.getByRole('button', { name: 'Sign in to workspace' })).toBeInTheDocument();
    // Header "Sign in" + closing CTA "Sign in" remain; the duplicate secondary hero "Sign in" is gone
    expect(view.getAllByRole('button', { name: /^Sign in$/i })).toHaveLength(2);
    expect(view.getByText(/Active sprint: 23 \/ 29 pts/i)).toBeInTheDocument();
  });
});
