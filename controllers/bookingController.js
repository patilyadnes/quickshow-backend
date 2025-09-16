import { inngest } from "../inngest/index.js";
import Booking from "../models/Booking.js";
import Show from "../models/Show.js"
import stripe from 'stripe'


// Function to check availability of selected seats for a movie
const checkSeatsAvailability = async (showId, selectedSeats)=>{
    try {
        const showData = await Show.findById(showId)
        if(!showData) return false;

        const occupiedSeats = showData.occupiedSeats;

        const isAnySeatTaken = selectedSeats.some(seat => occupiedSeats[seat]);

        return !isAnySeatTaken;
    } catch (error) {
        console.log(error.message);
        return false;
    }
}

export const createBooking = async (req, res)=>{
    try {
        // Support dev mode without Clerk; always ensure a userId value
        const authData = (req.auth && typeof req.auth === 'function') ? req.auth() : {};
        let userId = authData?.userId || 'dev_user';
        const {showId, selectedSeats} = req.body;
        let { origin } = req.headers;
        if (!origin) origin = 'http://localhost:5173';

        // In dev mode, skip strict availability check to allow local testing
        let isAvailable = true;
        let taken = [];
        if (process.env.NODE_ENV === 'production') {
            isAvailable = await checkSeatsAvailability(showId, selectedSeats)
        } else {
            // Soft-check in dev for diagnostics
            const showDataForCheck = await Show.findById(showId);
            if (!showDataForCheck) {
                return res.json({ success: false, message: "Show not found" });
            }
            const occupied = showDataForCheck.occupiedSeats || {};
            taken = selectedSeats.filter(seat => occupied[seat]);
            isAvailable = taken.length === 0;
        }

        if(!isAvailable){
            return res.json({success: false, message: "Selected Seats are not available.", takenSeats: taken})
        }

        // Get the show details
        const showData = await Show.findById(showId).populate('movie');

        // Create a new booking
        const booking = await Booking.create({
            user: userId,
            show: showId,
            amount: showData.showPrice * selectedSeats.length,
            bookedSeats: selectedSeats
        })

        selectedSeats.map((seat)=>{
            showData.occupiedSeats[seat] = userId;
        })

        showData.markModified('occupiedSeats');

        await showData.save();

         // If STRIPE is not configured, return a dummy URL for dev
         if (!process.env.STRIPE_SECRET_KEY) {
            booking.paymentLink = `${origin || ''}/my-bookings`;
            await booking.save();
            return res.json({ success: true, url: booking.paymentLink });
         }

         // Stripe Gateway Initialize
         const stripeInstance = new stripe(process.env.STRIPE_SECRET_KEY)

         // Creating line items to for Stripe
         const line_items = [{
            price_data: {
                currency: 'usd',
                product_data:{
                    name: showData.movie.title
                },
                unit_amount: Math.floor(booking.amount) * 100
            },
            quantity: 1
         }]

         const session = await stripeInstance.checkout.sessions.create({
            success_url: `${origin}/loading/my-bookings`,
            cancel_url: `${origin}/my-bookings`,
            line_items: line_items,
            mode: 'payment',
            metadata: {
                bookingId: booking._id.toString()
            },
            expires_at: Math.floor(Date.now() / 1000) + 30 * 60, // Expires in 30 minutes
         })

         booking.paymentLink = session.url
         await booking.save()

         // Run Inngest scheduler only if configured; ignore errors in dev
         try {
            await inngest.send({
                name: "app/checkpayment",
                data: {
                    bookingId: booking._id.toString()
                }
            })
         } catch (e) {
            // ignore in dev when no INNGEST key
         }

         res.json({success: true, url: session.url})

    } catch (error) {
        console.log(error.message);
        res.json({success: false, message: error.message})
    }
}

export const getOccupiedSeats = async (req, res)=>{
    try {
        
        const {showId} = req.params;
        const showData = await Show.findById(showId)

        const occupiedSeats = Object.keys(showData.occupiedSeats)

        res.json({success: true, occupiedSeats})

    } catch (error) {
        console.log(error.message);
        res.json({success: false, message: error.message})
    }
}