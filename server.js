import express from "express";
import cors from "cors";
import "dotenv/config";
import connectDB from "./configs/db.js";
import { clerkMiddleware } from "@clerk/express";
import { serve } from "inngest/express";
import { inngest, functions } from "./inngest/index.js";
import showRouter from "./routes/showRoutes.js";
import bookingRouter from "./routes/bookingRoutes.js";
import adminRouter from "./routes/adminRoutes.js";
import userRouter from "./routes/userRoutes.js";
import { stripeWebhooks } from "./controllers/stripeWebhooks.js";
import Movie from "./models/Movie.js";
import Show from "./models/Show.js";

const app = express();
const port = 3000;

await connectDB();

// Stripe Webhooks Route
app.use(
  "/api/stripe",
  express.raw({ type: "application/json" }),
  stripeWebhooks
);

// Middleware
app.use(express.json());
app.use(cors());

// Apply Clerk middleware only if a publishable key is configured
if (process.env.CLERK_PUBLISHABLE_KEY) {
  app.use(clerkMiddleware());
} else {
  console.warn(
    "CLERK_PUBLISHABLE_KEY not set; skipping Clerk middleware. Protected routes will not work."
  );
}

// API Routes
app.get("/", (req, res) => res.send("Server is Live!"));
app.use("/api/inngest", serve({ client: inngest, functions }));
app.use("/api/show", showRouter);
app.use("/api/booking", bookingRouter);
app.use("/api/admin", adminRouter);
app.use("/api/user", userRouter);

// Dev-only seed route to quickly populate demo data
app.post("/api/dev/seed", async (req, res) => {
  try {
    const demoMovies = [
      {
        _id: "demo-ironheart",
        title: "Ironheart",
        overview: "A genius inventor forges a suit of armor to rival any.",
        poster_path: "/bXi6IQiQDHD00JFio5ZSZOeRSBh.jpg",
        backdrop_path: "/xzdJ2BXgT9e2lH0i7gBkO0l3F6N.jpg",
        release_date: "2025-01-01",
        original_language: "en",
        tagline: "Forged from genius",
        genres: [
          { id: 28, name: "Action" },
          { id: 878, name: "Science Fiction" },
        ],
        casts: [{ id: 1, name: "Demo Actor" }],
        vote_average: 7.8,
        runtime: 130,
      },
      {
        _id: "demo-dune",
        title: "Dune: Echoes",
        overview: "Across Arrakis, destinies intertwine in sand and spice.",
        poster_path: "/1pdfLvkbY9ohJlCjQH2CZjjYVvJ.jpg",
        backdrop_path: "/8uhWvxgU2R3U0Z1vQn0K1wAZG7G.jpg",
        release_date: "2025-02-14",
        original_language: "en",
        tagline: "The desert calls again",
        genres: [
          { id: 12, name: "Adventure" },
          { id: 878, name: "Science Fiction" },
        ],
        casts: [{ id: 2, name: "Demo Star" }],
        vote_average: 8.6,
        runtime: 155,
      },
      {
        _id: "demo-insideout",
        title: "Inside Out: Feelings",
        overview: "New emotions arrive to shake things up.",
        poster_path: "/iuFNMS8U5cb6xfzi51Dbkovj7vM.jpg",
        backdrop_path: "/iuFNMS8U5cb6xfzi51Dbkovj7vM.jpg",
        release_date: "2025-03-20",
        original_language: "en",
        tagline: "Growing up is a trip",
        genres: [
          { id: 16, name: "Animation" },
          { id: 35, name: "Comedy" },
        ],
        casts: [{ id: 3, name: "Voice Talent" }],
        vote_average: 8.3,
        runtime: 102,
      },
      {
        _id: "tt-demo-12345",
        title: "Demo Movie",
        overview: "A demo movie used for local testing.",
        poster_path: "/bXi6IQiQDHD00JFio5ZSZOeRSBh.jpg",
        backdrop_path: "/bXi6IQiQDHD00JFio5ZSZOeRSBh.jpg",
        release_date: "2025-01-01",
        original_language: "en",
        tagline: "Just a demo",
        genres: [{ id: 1, name: "Demo" }],
        casts: [{ id: 1, name: "Demo Actor" }],
        vote_average: 8.1,
        runtime: 120,
      },
    ];

    // Upsert movies
    await Promise.all(
      demoMovies.map((m) =>
        Movie.updateOne({ _id: m._id }, m, { upsert: true })
      )
    );

    // Create shows for each movie
    const now = new Date();
    const showDocs = [];
    for (const m of demoMovies) {
      const times = [1, 3, 6];
      await Show.deleteMany({ movie: m._id });
      for (const h of times) {
        showDocs.push({
          movie: m._id,
          showDateTime: new Date(now.getTime() + h * 60 * 60 * 1000),
          showPrice: 12,
          occupiedSeats: {},
        });
      }
    }
    if (showDocs.length) {
      await Show.insertMany(showDocs);
    }

    res.json({
      success: true,
      movies: demoMovies.length,
      shows: showDocs.length,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Dev-only: clear occupied seats for a show
app.post('/api/dev/clear-seats/:showId', async (req, res) => {
  try {
    const { showId } = req.params;
    const show = await Show.findById(showId);
    if (!show) return res.status(404).json({ success: false, message: 'Show not found' });
    show.occupiedSeats = {};
    show.markModified('occupiedSeats');
    await show.save();
    res.json({ success: true });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
});

// Dev-only: bulk seed movies, casts, and showtimes
app.post('/api/dev/bulk-seed', async (req, res) => {
  try {
    const payload = req.body; // { movies: [ { _id, title, overview, poster_path, backdrop_path, release_date, original_language, tagline, genres, casts, vote_average, runtime, showtimes: [ { dateTimeISO, price } ] } ] }
    if (!payload || !Array.isArray(payload.movies)) {
      return res.status(400).json({ success: false, message: 'Invalid payload: expected { movies: [...] }' });
    }

    let movieUpserts = 0;
    let showsCreated = 0;

    for (const m of payload.movies) {
      const movieDoc = {
        _id: m._id,
        title: m.title,
        overview: m.overview || 'N/A',
        poster_path: m.poster_path,
        backdrop_path: m.backdrop_path || m.poster_path,
        release_date: m.release_date || new Date().toISOString().slice(0,10),
        original_language: m.original_language || 'en',
        tagline: m.tagline || '',
        genres: Array.isArray(m.genres) ? m.genres : [],
        casts: Array.isArray(m.casts) ? m.casts : [],
        vote_average: Number(m.vote_average ?? 7.5),
        runtime: Number(m.runtime ?? 120),
      };

      await Movie.updateOne({ _id: movieDoc._id }, movieDoc, { upsert: true });
      movieUpserts += 1;

      // replace existing shows for this movie
      await Show.deleteMany({ movie: movieDoc._id });

      const times = Array.isArray(m.showtimes) ? m.showtimes : [];
      const showDocs = times.map(t => ({
        movie: movieDoc._id,
        showDateTime: new Date(t.dateTimeISO),
        showPrice: Number(t.price ?? 12),
        occupiedSeats: {},
      }));

      if (showDocs.length) {
        await Show.insertMany(showDocs);
        showsCreated += showDocs.length;
      }
    }

    res.json({ success: true, movies: movieUpserts, shows: showsCreated });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.listen(port, () =>
  console.log(`Server listening at http://localhost:${port}`)
);
