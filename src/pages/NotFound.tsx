import { Page } from '../components/Shell';
import { EmptyState } from '../components/ui';
import { Link } from '../lib/router';

export function NotFound({ what = 'page' }: { what?: string }) {
  return (
    <Page title="Not found">
      <EmptyState title={`This ${what} doesn’t exist`} action={<Link to="/" className="btn btn--primary">Back to overview</Link>}>
        It may have been deleted, or the link is out of date. Your other data is untouched.
      </EmptyState>
    </Page>
  );
}
