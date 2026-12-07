import SiteHeader from '@/components/site/SiteHeader';
import SiteFooter from '@/components/site/SiteFooter';
import ChatWidget from '@/components/chat/ChatWidget';
import { getCustomerStories } from '@/lib/stories';

/** The public website: header, page, footer, and the chat box. The super admin dashboard (/admin) has its own layout. */
export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  // The "Customers" links (menu and footer) show only while there are customer stories (same cached request as the home section).
  const stories = await getCustomerStories();
  return (
    <>
      <SiteHeader showCustomers={stories.length > 0} />
      <main id="content">{children}</main>
      <SiteFooter showCustomers={stories.length > 0} />
      <ChatWidget />
    </>
  );
}
