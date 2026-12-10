const mockPush = jest.fn()
const mockSignOut = jest.fn()

jest.mock('@/utils/client', () => ({
  createClient: () => ({
    auth: {
      signOut: () => mockSignOut(),
      getSession: async () => ({
        data: { session: { user: { email: 'wramirez1980@example.com' } } },
      }),
    },
  }),
}))
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }))
// Billing failures surface as a toast, not a blocking window.alert.
jest.mock('sonner', () => ({
  toast: { error: jest.fn(), success: jest.fn() },
}))
jest.mock('next/link', () => ({
  __esModule: true,
  default: ({ children, href, onClick }: any) => (
    <a href={href} onClick={onClick}>
      {children}
    </a>
  ),
}))
jest.mock('next/image', () => ({
  __esModule: true,
  // eslint-disable-next-line @next/next/no-img-element
  default: ({ src, alt }: any) => <img src={src?.src ?? src} alt={alt} />,
}))
const mockSetTheme = jest.fn()
let mockTheme = 'dark'
jest.mock('next-themes', () => ({
  useTheme: () => ({ theme: mockTheme, setTheme: mockSetTheme }),
}))
// Tooltip primitives — render children directly
jest.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: any) => <>{children}</>,
  TooltipTrigger: ({ children }: any) => <>{children}</>,
  TooltipContent: ({ children }: any) => <>{children}</>,
  TooltipProvider: ({ children }: any) => <>{children}</>,
}))

import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppSidebar } from '../AppSidebar'
import { toast } from 'sonner'
import {
  PriorAuthProvider,
  usePriorAuthChat,
  usePriorAuthUi,
} from '../providers/PriorAuthProvider'
import { MobileSidebarProvider } from '../providers/MobileSidebarProvider'

function Seeder({ withAssistantMsg }: { withAssistantMsg: boolean }) {
  const { setChatMessages, setResponseReady } = usePriorAuthChat()
  React.useEffect(() => {
    if (withAssistantMsg) {
      setChatMessages([{ id: '1', role: 'assistant', content: 'hi' } as any])
      setResponseReady(true)
    }
  }, [withAssistantMsg, setChatMessages, setResponseReady])
  return null
}

import React from 'react'

const wrap = (
  ui: React.ReactNode,
  opts: { withAssistantMsg?: boolean } = {}
) => (
  <MobileSidebarProvider>
    <PriorAuthProvider>
      <Seeder withAssistantMsg={!!opts.withAssistantMsg} />
      {ui}
    </PriorAuthProvider>
  </MobileSidebarProvider>
)

/** Render and wait for the async session fetch (account card identity) to
 * settle, so state updates land inside act(). */
const renderSidebar = async (
  ui: React.ReactNode,
  opts: { withAssistantMsg?: boolean } = {}
) => {
  render(wrap(ui, opts))
  await screen.findByText('wramirez1980')
}

describe('AppSidebar', () => {
  beforeEach(() => {
    mockPush.mockReset()
    mockSignOut.mockReset()
    // Shared module mock — reset so one billing test can't satisfy the next.
    ;(toast.error as jest.Mock).mockReset()
    localStorage.clear()
    // The sidebar's org-membership effect calls fetch('/api/org') on mount.
    // Give every test a benign default (has-org); billing tests override it.
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: true, status: 200, json: async () => ({}) }) as any
  })

  it('Export nav is disabled until there is an assistant response', async () => {
    const onViewChange = jest.fn()
    await renderSidebar(
      <AppSidebar activeView="auth" onViewChange={onViewChange} />
    )
    const exportBtns = screen
      .getAllByRole('button')
      .filter((b) => /Waiting for response|Export/.test(b.textContent || ''))
    // Export button is disabled
    const exportBtn = exportBtns.find((b) => /Export/.test(b.textContent || '')) ||
      screen.getByText('Export').closest('button')!
    expect((exportBtn as HTMLButtonElement).disabled).toBe(true)
  })

  it('New Request toggles the request-form fly-out and shows the Requests view', async () => {
    const user = userEvent.setup()
    const onViewChange = jest.fn()
    function FlyoutProbe() {
      const { formFlyoutOpen } = usePriorAuthUi()
      return <span data-testid="flyout-state">{formFlyoutOpen ? 'open' : 'closed'}</span>
    }
    await renderSidebar(
      <>
        <AppSidebar activeView="export" onViewChange={onViewChange} />
        <FlyoutProbe />
      </>
    )
    const btn = screen.getByRole('button', { name: 'New Request' })
    expect(btn).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByTestId('flyout-state')).toHaveTextContent('closed')

    await user.click(btn)
    expect(screen.getByTestId('flyout-state')).toHaveTextContent('open')
    expect(btn).toHaveAttribute('aria-expanded', 'true')
    expect(onViewChange).toHaveBeenCalledWith('auth')

    await user.click(btn)
    expect(screen.getByTestId('flyout-state')).toHaveTextContent('closed')
  })

  it('publishes the rail width for the fly-out', async () => {
    await renderSidebar(<AppSidebar activeView="auth" onViewChange={() => {}} />)
    expect(document.documentElement.style.getPropertyValue('--rail-w')).toBe('76px')
  })

  it('Logout signs out and pushes to /auth/login', async () => {
    const user = userEvent.setup()
    mockSignOut.mockResolvedValue(undefined)
    await renderSidebar(<AppSidebar activeView="auth" onViewChange={() => {}} />)
    await user.click(screen.getAllByText('Logout')[0].closest('button')!)
    await waitFor(() => expect(mockSignOut).toHaveBeenCalled())
    expect(mockPush).toHaveBeenCalledWith('/auth/login')
  })

  it('Manage Billing opens the portal in a new tab on success', async () => {
    const user = userEvent.setup()
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ url: 'https://billing.example/portal' }),
    })
    global.fetch = fetchMock as any
    // Billing is reached from the account card, which opens a blank tab
    // synchronously and redirects it once the Stripe URL resolves.
    const billingTab = { location: { href: '' }, close: jest.fn() }
    const openSpy = jest
      .spyOn(window, 'open')
      .mockReturnValue(billingTab as unknown as Window)
    await renderSidebar(<AppSidebar activeView="auth" onViewChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Billing' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    await waitFor(() =>
      expect(billingTab.location.href).toBe('https://billing.example/portal')
    )
    expect(openSpy).toHaveBeenCalledWith('', '_blank')
    openSpy.mockRestore()
  })

  // A 404 covers several distinct causes (no customer on the profile, deleted
  // customer, customer belonging to another Stripe environment). The client
  // used to collapse them into "complete your subscription", which told paying
  // subscribers to subscribe again and hid the real reason — so it must relay
  // whatever the server said.
  it('Manage Billing surfaces the server message on 404', async () => {
    const user = userEvent.setup()
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({
        error: "This account's billing lives in a different Stripe environment",
      }),
    }) as any
    const billingTab = { location: { href: '' }, close: jest.fn() }
    const openSpy = jest
      .spyOn(window, 'open')
      .mockReturnValue(billingTab as unknown as Window)
    await renderSidebar(<AppSidebar activeView="auth" onViewChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Billing' }))
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining('different Stripe environment')
      )
    )
    expect(billingTab.close).toHaveBeenCalled()
    openSpy.mockRestore()
  })

  it('Manage Billing falls back to a generic message when the body has none', async () => {
    const user = userEvent.setup()
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({}),
    }) as any
    const billingTab = { location: { href: '' }, close: jest.fn() }
    const openSpy = jest
      .spyOn(window, 'open')
      .mockReturnValue(billingTab as unknown as Window)
    await renderSidebar(<AppSidebar activeView="auth" onViewChange={() => {}} />)
    await user.click(screen.getByRole('button', { name: 'Billing' }))
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining('Unable to open billing portal')
      )
    )
    expect(billingTab.close).toHaveBeenCalled()
    openSpy.mockRestore()
  })

  it('clicking nav switches view', async () => {
    const user = userEvent.setup()
    const onViewChange = jest.fn()
    await renderSidebar(
      <AppSidebar activeView="auth" onViewChange={onViewChange} />,
      { withAssistantMsg: true }
    )
    await user.click(screen.getAllByText('Export')[0].closest('button')!)
    expect(onViewChange).toHaveBeenCalledWith('export')
  })

  it('marks the active route with aria-current', async () => {
    await renderSidebar(<AppSidebar activeView="auth" onViewChange={() => {}} />)
    const requests = screen.getByRole('button', { name: 'Requests' })
    expect(requests).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: 'Export' })).not.toHaveAttribute(
      'aria-current'
    )
  })

  it('exposes a labeled primary nav', async () => {
    await renderSidebar(<AppSidebar activeView="auth" onViewChange={() => {}} />)
    expect(screen.getByRole('navigation', { name: 'Primary' })).toBeInTheDocument()
  })

  // NOTE: pin/nav clicks below use fireEvent (no pointer-move simulation).
  // userEvent.click moves the virtual pointer first, which fires a spurious
  // mouseleave on the zone in jsdom (the pin is a zone descendant, so a real
  // browser keeps hover) — that unmounts the conditional pin mid-click.
  it('hover floats the rail open with scrim; pinning removes the scrim and widens the gutter', async () => {
    const user = userEvent.setup()
    await renderSidebar(<AppSidebar activeView="auth" onViewChange={() => {}} />)
    const zone = screen.getByTestId('flyout-zone')
    const scrim = screen.getByTestId('flyout-scrim')

    // Collapsed: pin hidden, gutter at 76px, scrim transparent.
    expect(screen.queryByRole('button', { name: /Pin sidebar/i })).toBeNull()
    expect(zone.className).toContain('md:w-[76px]')
    expect(scrim.className).toContain('opacity-0')

    // Hover: floats open (gutter unchanged) with scrim.
    await user.hover(zone)
    expect(zone.className).toContain('md:w-[76px]')
    expect(scrim.className).toContain('opacity-100')
    const pin = screen.getByRole('button', { name: 'Pin sidebar open' })

    // Pin: static sidebar — gutter widens, scrim gone.
    fireEvent.click(pin)
    expect(zone.className).toContain('md:w-[256px]')
    expect(scrim.className).toContain('opacity-0')
    expect(
      screen.getByRole('button', { name: 'Unpin sidebar' })
    ).toHaveAttribute('aria-pressed', 'true')

    // Unpin while still hovered: floats again.
    fireEvent.click(screen.getByRole('button', { name: 'Unpin sidebar' }))
    expect(zone.className).toContain('md:w-[76px]')
  })

  it('selecting an item collapses the floated rail (unless pinned)', async () => {
    const user = userEvent.setup()
    await renderSidebar(
      <AppSidebar activeView="auth" onViewChange={() => {}} />,
      { withAssistantMsg: true }
    )
    const zone = screen.getByTestId('flyout-zone')
    await user.hover(zone)
    expect(screen.getByTestId('flyout-scrim').className).toContain('opacity-100')
    fireEvent.click(screen.getByRole('button', { name: 'Requests' }))
    expect(screen.getByTestId('flyout-scrim').className).toContain('opacity-0')
  })

  it('shows the account card identity from the session email', async () => {
    await renderSidebar(<AppSidebar activeView="auth" onViewChange={() => {}} />)
    expect(screen.getByText('wramirez1980')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Billing' })
    ).toBeInTheDocument()
  })

  // Organizations aren't a supported product surface, so the group header is a
  // label that only expands and collapses — it must not navigate anywhere.
  it('Developer is a collapsible header, not a link', async () => {
    const user = userEvent.setup()
    await renderSidebar(<AppSidebar activeView="auth" onViewChange={() => {}} />)

    const header = await screen.findByRole('button', { name: 'Developer' })
    expect(header).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByRole('link', { name: 'Organization' })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Developer' })).not.toBeInTheDocument()

    // Collapsing hides both API rows.
    await user.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: 'API Keys' })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('link', { name: 'API Playground' })
    ).not.toBeInTheDocument()

    await user.click(header)
    expect(screen.getByRole('link', { name: 'API Keys' })).toHaveAttribute(
      'href',
      '/agents/api-keys'
    )
    expect(
      screen.getByRole('link', { name: 'API Playground' })
    ).toHaveAttribute('href', '/agents/api-playground')
  })

  it('Theme is a collapsed accordion that sets the color theme', async () => {
    mockTheme = 'dark'
    mockSetTheme.mockReset()
    const user = userEvent.setup()
    await renderSidebar(<AppSidebar activeView="auth" onViewChange={() => {}} />)

    const header = await screen.findByRole('button', { name: 'Theme' })
    expect(header).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('radio', { name: 'Classic' })).not.toBeInTheDocument()

    await user.click(header)
    expect(header).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('radio', { name: 'Midnight' })).toHaveAttribute(
      'aria-checked',
      'true'
    )
    expect(screen.getByRole('radio', { name: 'Classic' })).toHaveAttribute(
      'aria-checked',
      'false'
    )

    await user.click(screen.getByRole('radio', { name: 'Classic' }))
    expect(mockSetTheme).toHaveBeenCalledWith('light')
  })

  // Exception path: no org but API access paid for — the API rows stand alone
  // rather than hiding behind a group header the user can't see the point of.
  it('surfaces the API rows without a Developer header when there is no org', async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue({ ok: false, status: 404, json: async () => ({}) }) as any
    await renderSidebar(<AppSidebar activeView="auth" onViewChange={() => {}} />)

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Developer' })
      ).not.toBeInTheDocument()
    )
    expect(screen.getByRole('link', { name: 'API Keys' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'API Playground' })).toBeInTheDocument()
  })
})
