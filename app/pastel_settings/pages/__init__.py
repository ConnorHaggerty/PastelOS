CATEGORIES = [
    ('system', 'System & Security', 'computer-symbolic', 'sky'),
    ('network', 'Network & Internet', 'network-wired-symbolic', 'mint'),
    ('hardware', 'Hardware & Sound', 'audio-speakers-symbolic', 'peach'),
    ('personal', 'Personalization', 'applications-graphics-symbolic', 'lavender'),
    ('pastel', 'Pastel Shell', 'view-reveal-symbolic', 'mint'),
    ('accounts', 'Accounts', 'system-users-symbolic', 'rose'),
    ('clock', 'Clock & Region', 'preferences-system-time-symbolic', 'lemon'),
    ('apps', 'Apps', 'view-app-grid-symbolic', 'coral'),
    ('ai', 'Agents', 'system-run-symbolic', 'sky'),
    ('tools', 'Tools', 'applications-utilities-symbolic', 'peach'),
    ('tweaks', 'Tweaks', 'applications-system-symbolic', 'lavender'),
    ('shell-ext', 'Extensions', 'application-x-addon-symbolic', 'coral'),
    ('access', 'Ease of Access', 'preferences-desktop-accessibility-symbolic', 'mint'),
]

from .about import AboutPage  # noqa: E402
from .power import PowerPage  # noqa: E402
from .storage import StoragePage  # noqa: E402
from .services import ServicesPage  # noqa: E402
from .privacy import PrivacyPage  # noqa: E402
from .updates import UpdatesPage  # noqa: E402
from .network import AdaptersPage, WifiPage, VpnProxyPage  # noqa: E402
from .sound import SoundPage  # noqa: E402
from .display import DisplayPage  # noqa: E402
from .bluetooth import BluetoothPage  # noqa: E402
from .input import MousePage, KeyboardPage  # noqa: E402
from .hardware import DevicesPage, PrintersPage  # noqa: E402
from .appearance import AppearancePage, ThemesPage, FontsPage, WallpaperPage, ExtensionsPage  # noqa: E402
from .pastel_shell import PastelShellPage, DashboardPage, FeedsPage  # noqa: E402
from .users import UsersPage  # noqa: E402
from .clock import DateTimePage, RegionPage  # noqa: E402
from .apps import DefaultAppsPage, StartupPage, AllAppsPage, NotificationsPage  # noqa: E402
from .access import AccessibilityPage  # noqa: E402
from .agents import AgentsPage, SafeguardsPage  # noqa: E402
from .domain import ComputerNamePage  # noqa: E402
from .tools import (SystemToolsPage, EventViewerPage, TaskSchedulerPage, EnvVarsPage, HostsPage,  # noqa: E402
                    FolderOptionsPage, VirtualMemoryPage)
from .gnome import WindowTweaksPage, TopBarTweaksPage, GeneralTweaksPage, ExtensionStorePage  # noqa: E402
from .gnome_native import SearchPage, SharingPage, MultitaskingPage, WellbeingPage, OnlineAccountsPage  # noqa: E402
from .layouts import LayoutPage  # noqa: E402

PAGE_CLASSES = [
    AboutPage, PowerPage, StoragePage, PrivacyPage, ServicesPage, UpdatesPage,
    AdaptersPage, WifiPage, VpnProxyPage, SharingPage,
    SoundPage, DisplayPage, BluetoothPage, MousePage, KeyboardPage, DevicesPage, PrintersPage,
    AppearancePage, LayoutPage, ThemesPage, FontsPage, WallpaperPage, MultitaskingPage,
    PastelShellPage, DashboardPage, FeedsPage,
    UsersPage, ComputerNamePage, OnlineAccountsPage, WellbeingPage,
    DateTimePage, RegionPage,
    DefaultAppsPage, StartupPage, NotificationsPage, SearchPage, AllAppsPage,
    AgentsPage, SafeguardsPage,
    SystemToolsPage, EventViewerPage, TaskSchedulerPage, EnvVarsPage, HostsPage, FolderOptionsPage, VirtualMemoryPage,
    WindowTweaksPage, TopBarTweaksPage, GeneralTweaksPage,
    ExtensionsPage, ExtensionStorePage,
    AccessibilityPage,
]
