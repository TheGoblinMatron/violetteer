import { Button } from '../design-system/index.ts';
import { FavoriteBorder, Search, YardOutlined } from '../design-system/icons.ts';
import { Link, useLocation } from 'react-router-dom';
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
            <Button component={Link} size="large" variant="contained" to={authLink('register', location)}>
              Create a free account
            </Button>
            <Button component={Link} size="large" variant="outlined" to={authLink('login', location)}>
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
          <YardOutlined />
          <h2>Manage your collection</h2>
          <p>Keep notes and photos together for each plant you grow.</p>
        </li>
        <li>
          <FavoriteBorder />
          <h2>Build your wishlist</h2>
          <p>Save the varieties you’d love to bring home next.</p>
        </li>
      </ul>
    </main>
  );
}
