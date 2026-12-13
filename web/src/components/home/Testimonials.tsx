import { FormEvent, useEffect, useState } from 'react';
import Image from 'next/image';
import { AiFillQuestionCircle } from 'react-icons/ai';
import { FaQuoteLeft } from 'react-icons/fa6';
import { Loader2 } from 'lucide-react';
import axios from '@/lib/axios.config';
import { notifications } from '@mantine/notifications';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface ITestimonialItem {
  id?: string;
  content: string;
  postedBy: {
    name: string;
    role: string;
    image?: string;
  };
}

const defaultTestimonials: ITestimonialItem[] = [
  {
    id: 'default-1',
    content:
      'I love how this platform allows me to connect directly with artists I admire. The early access to unreleased songs is a game-changer for fans who want to support their favorites.',
    postedBy: {
      name: 'Taylor M.',
      role: 'Music enthusiast',
      image: '/testimonials/taylor.png',
    },
  },
  {
    id: 'default-2',
    content:
      'As a fan, being able to support my favorite artists and get exclusive content is amazing. It feels great to be part of their journey and get a sneak peek of their new music!',
    postedBy: {
      name: 'Alex R.',
      role: 'Music enthusiast',
      image: '/testimonials/alex.png',
    },
  },
  {
    id: 'default-3',
    content:
      'From the artist’s perspective, this platform provides an invaluable way to reach out to fans and get early support. It’s been a fantastic experience!',
    postedBy: {
      name: 'Riley K.',
      role: 'Music Producer',
      image: '/testimonials/riley.png',
    },
  },
];

export default function Testimonials() {
  const [items, setItems] = useState<ITestimonialItem[]>(defaultTestimonials);
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState('Music Fan');
  const [content, setContent] = useState('');
  const [website, setWebsite] = useState('');

  useEffect(() => {
    axios
      .get('/testimonials')
      .then((res) => {
        const remote = res.data?.testimonials;
        if (Array.isArray(remote) && remote.length > 0) {
          const mapped: ITestimonialItem[] = remote.map((t: any) => ({
            id: t._id,
            content: t.content,
            postedBy: {
              name: t.name,
              role: t.role || 'Music Fan',
            },
          }));
          setItems([...mapped, ...defaultTestimonials]);
        }
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) {
      notifications.show({
        title: 'Invalid Name',
        message: 'Please enter your name (at least 2 characters).',
        color: 'red',
      });
      return;
    }
    if (content.trim().length < 10) {
      notifications.show({
        title: 'Too Short',
        message: 'Please write at least 10 characters about your experience.',
        color: 'red',
      });
      return;
    }

    setSubmitting(true);
    try {
      const { data } = await axios.post('/testimonials', {
        name: name.trim(),
        role: role.trim() || 'Music Fan',
        content: content.trim(),
        website,
      });

      if (data?.success && data?.testimonial) {
        const created: ITestimonialItem = {
          id: data.testimonial._id,
          content: data.testimonial.content,
          postedBy: {
            name: data.testimonial.name,
            role: data.testimonial.role || 'Music Fan',
          },
        };
        setItems((prev) => [created, ...prev]);
        notifications.show({
          title: 'Thank you!',
          message: data.message || 'Your experience has been shared!',
          color: 'teal',
        });
        setName('');
        setRole('Music Fan');
        setContent('');
        setWebsite('');
        setOpen(false);
      }
    } catch (error: any) {
      notifications.show({
        title: 'Could not submit',
        message:
          error?.response?.data?.message ||
          'Failed to share your experience. Please try again.',
        color: 'red',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full px-4 md:px-6 my-24">
      <div className="w-full mx-auto max-w-7xl flex flex-col items-center gap-y-5">
        <button
          type="button"
          onClick={() => setOpen(true)}
          title="Click to share your experience about SpedArt"
          className="group flex items-center gap-x-2 rounded-full px-4 py-1.5 transition-all hover:bg-primary/10 cursor-pointer"
        >
          <AiFillQuestionCircle className="text-2xl text-primary transition-transform group-hover:scale-110" />
          <p className="font-medium group-hover:text-primary transition-colors">
            What are others saying about us?
          </p>
          <span className="text-xs text-primary underline ml-1">
            Share yours
          </span>
        </button>

        <h3 className="text-primary-text text-4xl font-semibold max-w-2xl text-center">
          Discover the experiences of our community
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-5 w-full">
          {items.slice(0, 6).map((testimonial, index) => (
            <div
              key={testimonial.id || `${testimonial.postedBy.name}-${index}`}
              className="bg-[#FEFAFF] rounded-md p-5 space-y-4 flex flex-col justify-between"
            >
              <div className="space-y-4">
                <FaQuoteLeft className="text-3xl text-primary/80" />
                <p>{testimonial.content}</p>
              </div>
              <div className="flex items-center gap-x-3 pt-2">
                {testimonial.postedBy.image ? (
                  <Image
                    src={testimonial.postedBy.image}
                    alt={testimonial.postedBy.name}
                    width={40}
                    height={40}
                    className="rounded-full object-cover"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-primary/15 text-primary font-semibold flex items-center justify-center shrink-0 uppercase">
                    {testimonial.postedBy.name.charAt(0)}
                  </div>
                )}
                <p className="text-sm font-medium">
                  {testimonial.postedBy.name}, {testimonial.postedBy.role}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Share Your Experience</DialogTitle>
            <DialogDescription>
              Tell the community what you think about SpedArt!
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4 pt-2">
            {/* Honeypot against spam bots */}
            <input
              type="text"
              name="website"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
              style={{
                position: 'absolute',
                left: '-9999px',
                opacity: 0,
                height: 0,
                width: 0,
              }}
            />
            <div className="space-y-1.5">
              <Label htmlFor="exp-name">Your Name</Label>
              <Input
                id="exp-name"
                placeholder="e.g. Jean Paul"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                minLength={2}
                maxLength={80}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="exp-role">Who are you?</Label>
              <Input
                id="exp-role"
                placeholder="e.g. Music Fan, Artist, Producer"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                maxLength={60}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="exp-content">Your Experience</Label>
              <Textarea
                id="exp-content"
                placeholder="Share how SpedArt has helped you discover or support music..."
                value={content}
                onChange={(e) => setContent(e.target.value)}
                required
                minLength={10}
                maxLength={500}
                rows={4}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
                disabled={submitting}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  'Share Experience'
                )}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
