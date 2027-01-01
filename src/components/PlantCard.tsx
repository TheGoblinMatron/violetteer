import { useAuth } from '../context/useAuth.ts';
import { useThumbnail } from '../offline/useThumbnail.ts';
import type { PlantDisplay, Photo } from '../../shared/api.ts';
import { namesFor, nameLabel, searchKey, matchName } from '../../shared/cultivarNames.ts';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { IconButton } from '../design-system/index.ts';
import { CheckCircle, AddCircleOutlined, Favorite, FavoriteBorder, Close } from '../design-system/icons.ts';

function PlantPhoto({ photo }: { photo?: Photo | null }) {
  const src = useThumbnail(photo);
  const [failedSource, setFailedSource] = useState<string | null>(null);

  return (
    <div className="plant-photo">
      {src && failedSource !== src ? (
        <img src={src} alt="" loading="lazy" onError={() => setFailedSource(src)} />
      ) : (
        <span className="missing-photo">No photo</span>
      )}
    </div>
  );
}

export default function PlantCard({
  plant,
  isOwned,
  isWishlisted,
  onToggleOwned,
  onToggleWishlist,
  onRemove,
  verbose = false,
  searchTerms = [],
}: {
  plant: PlantDisplay;
  isOwned?: boolean;
  isWishlisted?: boolean;
  onToggleOwned?: () => void;
  onToggleWishlist?: () => void;
  onRemove?: () => void;
  verbose?: boolean;
  searchTerms?: string[];
}) {
  const { readOnly } = useAuth();
  const { listing, additional } = namesFor(plant);
  const matches = searchTerms.map((term) => matchName(plant, searchKey(term)));
  const name =
    (verbose || !('primaryPhoto' in plant)) && plant.regNum ? `${listing} (${plant.regNum})` : listing;
  const description = plant.description || '';
  // Some imported descriptions use a caret for an apostrophe in the name.
  // Compare only the heading, leaving the original description text intact.
  const prefix = description.slice(0, name.length).replaceAll('^', "'");
  const details = prefix === name ? description.slice(name.length).trim() : description;
  const content = (
    <>
      {'primaryPhoto' in plant && <PlantPhoto photo={plant.primaryPhoto} />}
      <div className="plant-caption">
        <h2>{name}</h2>
        {additional.map((form) => {
          const match = matches.find((m) => m?.form === form);
          return (
            <div key={form.kind} className="plant-alias">
              <span>
                {match ? 'Matched ' : ''}
                {nameLabel(form)}
              </span>
              {form.reviewed ? form.text : match?.text || form.text}
            </div>
          );
        })}
        {verbose && details ? <div className="plant-description">{details}</div> : plant.hybridizer}
      </div>
    </>
  );

  return (
    <article className="plant-card">
      {plant.id ? (
        <Link className="plant-link" to={`/plant/${plant.id}`}>
          {content}
        </Link>
      ) : (
        <div className="plant-link">{content}</div>
      )}
      {!readOnly && onRemove && (
        <IconButton className="plant-remove" size="small" onClick={onRemove} title="Remove">
          <Close fontSize="small" />
        </IconButton>
      )}
      {readOnly && (isOwned || isWishlisted) && (
        <small>
          {[isOwned && 'In collection', isWishlisted && 'On wishlist'].filter(Boolean).join(' · ')}
        </small>
      )}
      {!readOnly && (onToggleOwned || onToggleWishlist) && (
        <div className="plant-actions">
          {onToggleOwned && (
            <IconButton
              size="small"
              color={isOwned ? 'success' : 'default'}
              onClick={onToggleOwned}
              aria-pressed={!!isOwned}
              title={isOwned ? 'Remove from collection' : 'Add to collection'}
            >
              {isOwned ? <CheckCircle fontSize="small" /> : <AddCircleOutlined fontSize="small" />}
            </IconButton>
          )}
          {onToggleWishlist && (
            <IconButton
              size="small"
              color={isWishlisted ? 'error' : 'default'}
              onClick={onToggleWishlist}
              aria-pressed={!!isWishlisted}
              title={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
            >
              {isWishlisted ? <Favorite fontSize="small" /> : <FavoriteBorder fontSize="small" />}
            </IconButton>
          )}
        </div>
      )}
    </article>
  );
}
