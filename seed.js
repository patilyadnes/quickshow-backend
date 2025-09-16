import 'dotenv/config';
import mongoose from 'mongoose';
import Movie from './models/Movie.js';
import Show from './models/Show.js';

async function runSeed() {
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    console.error('MONGODB_URI not set. Add it to your environment.');
    process.exit(1);
  }

  await mongoose.connect(`${mongoUri}/quickshow`);

  const movieId = 'tt-demo-12345';
  const now = new Date();
  const inOneHour = new Date(now.getTime() + 60 * 60 * 1000);
  const inThreeHours = new Date(now.getTime() + 3 * 60 * 60 * 1000);

  const movieDoc = {
    _id: movieId,
    title: 'Demo Movie',
    overview: 'A demo movie used for local testing.',
    poster_path: '/demo-poster.jpg',
    backdrop_path: '/demo-backdrop.jpg',
    release_date: '2025-01-01',
    original_language: 'en',
    tagline: 'Just a demo',
    genres: [{ id: 1, name: 'Demo' }],
    casts: [{ id: 1, name: 'Demo Actor' }],
    vote_average: 8.1,
    runtime: 120,
  };

  await Movie.updateOne({ _id: movieId }, movieDoc, { upsert: true });

  const shows = [
    {
      movie: movieId,
      showDateTime: inOneHour,
      showPrice: 12,
      occupiedSeats: {},
    },
    {
      movie: movieId,
      showDateTime: inThreeHours,
      showPrice: 12,
      occupiedSeats: {},
    },
  ];

  // Remove old demo shows then insert fresh ones
  await Show.deleteMany({ movie: movieId });
  await Show.insertMany(shows);

  console.log('Seed complete. Inserted demo movie and shows.');
  await mongoose.disconnect();
}

runSeed().catch((err) => {
  console.error(err);
  process.exit(1);
});


