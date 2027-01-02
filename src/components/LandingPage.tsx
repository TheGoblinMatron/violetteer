import { Button } from '../design-system/index.ts';
import { Heart, Search, Sprout } from '../design-system/icons.ts';
import { Link, useLocation } from 'react-router';
import { authLink } from '../lib/auth-navigation.ts';
import './LandingPage.css';

export default function LandingPage() {
  const location = useLocation();
  return (
    <main className="landing">
      <section className="landing-hero">
        <div>
          <h1>
            Every violet
            <br />
            has a <em>story.</em>
          </h1>
          <p>
            Discover African violets, organize your collection, and keep track of the ones you dream of
            growing.
          </p>
          <div className="landing-actions">
            <Button size="large" variant="primary" to={authLink('register', location)}>
              Create a free account
            </Button>
            <Button size="large" variant="outline" to={authLink('login', location)}>
              Sign in
            </Button>
          </div>
        </div>
        <img src="/windowsill.webp" width="1536" height="1024" alt="" />
      </section>
      <ul className="landing-features">
        <li>
          <Search />
          <h2>Explore the catalog</h2>
          <p>Look up a violet by name or find its registration number.</p>
        </li>
        <li>
          <Sprout />
          <h2>Manage your collection</h2>
          <p>Keep notes and photos together for each plant you grow.</p>
        </li>
        <li>
          <Heart />
          <h2>Build your wishlist</h2>
          <p>Save the varieties you’d love to bring home next.</p>
        </li>
      </ul>
    </main>
  );
}
