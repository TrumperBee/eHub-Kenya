import { Link } from 'react-router-dom';
import { Compass, Home } from 'lucide-react';
import Seo from '../../components/common/Seo';

export default function NotFoundPage() {
  return (
    <div className="w-full max-w-screen overflow-x-hidden pt-[68px] min-h-screen flex items-center justify-center px-4" style={{ background: '#F5F5F5' }}>
      <Seo
        title="Page Not Found | eHub Market"
        description="The page you requested could not be found on eHub Market. Browse eFootball accounts or return to the homepage."
        path="/404"
      />
      <div className="max-w-lg w-full text-center card p-8 md:p-10">
        <p className="font-heading text-xs font-bold uppercase tracking-[0.2em] mb-3" style={{ color: '#003BFF' }}>404</p>
        <h1 className="font-heading text-3xl md:text-4xl font-extrabold uppercase mb-4" style={{ color: '#001450' }}>
          Page Not Found
        </h1>
        <p className="text-sm leading-relaxed mb-8" style={{ color: '#6B7280' }}>
          The page you requested does not exist or may have moved. Browse eFootball accounts from approved sellers or head back to the homepage.
        </p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            to="/browse"
            className="inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 font-heading font-bold text-sm uppercase text-white"
            style={{ background: '#003BFF' }}
          >
            <Compass size={16} /> Browse accounts
          </Link>
          <Link
            to="/"
            className="inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 font-heading font-bold text-sm uppercase"
            style={{ background: '#FFF100', color: '#001450' }}
          >
            <Home size={16} /> Home
          </Link>
        </div>
      </div>
    </div>
  );
}
