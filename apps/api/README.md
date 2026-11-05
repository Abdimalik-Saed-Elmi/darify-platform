# SkyProperty Backend API

Domain vocabulary lives in [`CONTEXT.md`](../CONTEXT.md); architectural decisions in [`docs/adr/`](../docs/adr/).

A modern Node.js Express API built with TypeScript and Prisma ORM.

## 🚀 Features

- **Express.js** - Fast, unopinionated web framework
- **TypeScript** - Type-safe JavaScript
- **Prisma ORM** - Modern database toolkit
- **PostgreSQL** - Robust, open-source database
- **Input Validation** - Express-validator for request validation
- **Security** - Helmet, CORS, rate limiting
- **Logging** - Morgan HTTP request logger
- **Environment Configuration** - Dotenv for environment variables

## 📋 Prerequisites

- Node.js (v16 or higher)
- PostgreSQL database
- npm or yarn package manager

## 🛠️ Installation

1. **Clone the repository**
   ```bash
   git clone <repository-url>
   cd skypos-backend
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Set up environment variables**
   ```bash
   cp env.example .env
   ```
   
   Edit `.env` file with your database configuration:
   ```env
   DATABASE_URL="postgresql://username:password@localhost:5432/skypos_db?schema=public"
   PORT=3000
   NODE_ENV=development
   ```

4. **Set up the database**
   ```bash
   # Generate Prisma client
   npm run db:generate
   
   # Push schema to database
   npm run db:push
   
   # Seed the database with sample data
   npm run db:seed
   ```

5. **Start the development server**
   ```bash
   npm run dev
   ```

## 📚 Available Scripts

- `npm run dev` - Start development server with hot reload
- `npm run build` - Build the TypeScript code
- `npm start` - Start production server
- `npm run db:generate` - Generate Prisma client
- `npm run db:push` - Push schema changes to database
- `npm run db:migrate` - Run database migrations
- `npm run db:studio` - Open Prisma Studio
- `npm run db:seed` - Seed database with sample data

## 🗄️ Database Schema

### User Model
- `id` - Unique identifier (CUID)
- `email` - Email address (unique)
- `name` - User's full name
- `password` - Hashed password
- `createdAt` - Creation timestamp
- `updatedAt` - Last update timestamp

### Post Model
- `id` - Unique identifier (CUID)
- `title` - Post title
- `content` - Post content
- `published` - Publication status
- `authorId` - Reference to User
- `createdAt` - Creation timestamp
- `updatedAt` - Last update timestamp

## 🔌 API Endpoints

### Health Check
- `GET /health` - Server health status

### Users
- `GET /api/users` - Get all users
- `GET /api/users/:id` - Get user by ID
- `POST /api/users` - Create new user
- `PUT /api/users/:id` - Update user
- `DELETE /api/users/:id` - Delete user

### Posts
- `GET /api/posts` - Get all posts (with optional filters)
- `GET /api/posts/:id` - Get post by ID
- `POST /api/posts` - Create new post
- `PUT /api/posts/:id` - Update post
- `DELETE /api/posts/:id` - Delete post
- `PATCH /api/posts/:id/publish` - Publish/unpublish post

## 📝 API Examples

### Create a User
```bash
curl -X POST http://localhost:3000/api/users \
  -H "Content-Type: application/json" \
  -d '{
    "email": "user@example.com",
    "name": "John Doe",
    "password": "password123"
  }'
```

### Create a Post
```bash
curl -X POST http://localhost:3000/api/posts \
  -H "Content-Type: application/json" \
  -d '{
    "title": "My First Post",
    "content": "This is the content of my first post.",
    "published": true,
    "authorId": "user-id-here"
  }'
```

### Get All Posts
```bash
curl http://localhost:3000/api/posts
```

### Get Published Posts Only
```bash
curl "http://localhost:3000/api/posts?published=true"
```

## 🔧 Development

### Project Structure
```
src/
├── index.ts          # Main application entry point
├── lib/
│   └── prisma.ts     # Prisma client singleton
├── routes/
│   ├── userRoutes.ts # User API routes
│   └── postRoutes.ts # Post API routes
└── prisma/
    └── seed.ts       # Database seed script
```

### Adding New Routes
1. Create a new route file in `src/routes/`
2. Import and use the router in `src/index.ts`
3. Follow the existing pattern for validation and error handling

### Database Changes
1. Update the Prisma schema in `prisma/schema.prisma`
2. Run `npm run db:generate` to update the client
3. Run `npm run db:push` to apply changes to the database

## 🚀 Deployment

1. **Build the application**
   ```bash
   npm run build
   ```

2. **Set production environment variables**
   ```env
   NODE_ENV=production
   DATABASE_URL="your-production-database-url"
   ```

3. **Start the production server**
   ```bash
   npm start
   ```

## 🔒 Security Considerations

- Passwords should be hashed using bcrypt or similar
- Implement JWT authentication for protected routes
- Use HTTPS in production
- Regularly update dependencies
- Implement proper input sanitization
- Use environment variables for sensitive data

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Add tests if applicable
5. Submit a pull request

## 📄 License

This project is licensed under the MIT License.
