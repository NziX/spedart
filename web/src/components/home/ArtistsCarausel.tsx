import { Card } from "@/components/ui/card";
import {
	Carousel,
	CarouselContent,
	CarouselItem,
	CarouselNext,
	CarouselPrevious,
} from "@/components/ui/carousel";
import { useGetAllArtists } from "@/services/artists";
import Image from "next/image";
import Link from "next/link";
import { IoPerson } from "react-icons/io5";
import { Button } from "../ui/button";

export function ArtistsCarousel() {
	const { data: activeArtists, isLoading } = useGetAllArtists();
	const artistsList = activeArtists ?? [];

	return (
		<div className="w-full flex flex-col items-center space-y-8 my-20 px-6">
			<h2 className="text-3xl text-primary-text font-semibold text-center">
				Support and Explore Artists You Love
			</h2>

			{isLoading ? (
				<div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 w-full">
					{[1, 2, 3, 4].map((idx) => (
						<div
							key={idx}
							className="h-[300px] rounded-xl bg-muted animate-pulse"
						/>
					))}
				</div>
			) : artistsList.length === 0 ? (
				<div className="w-full max-w-xl text-center py-10 px-4 rounded-xl border bg-card text-muted-foreground">
					No active registered artists yet. Be the first to join!
				</div>
			) : (
				<Carousel
					opts={{
						align: "start",
					}}
					className="w-full"
				>
					<CarouselContent>
						{artistsList.map((artist) => {
							const displayName =
								artist.stageName ||
								`${artist.firstName} ${artist.lastName}`.trim();
							return (
								<CarouselItem
									key={artist._id}
									className="md:basis-1/3 lg:basis-1/4"
								>
									<Link href={`/artists/${artist._id}`}>
										<div className="p-1 rounded-xl">
											<Card className="relative rounded-xl w-full h-[400px] md:h-[300px] overflow-hidden group cursor-pointer">
												{artist.profilePicture ? (
													<Image
														src={artist.profilePicture}
														alt={displayName}
														fill
														className="w-full object-cover h-full rounded-xl transition-transform duration-300 group-hover:scale-105"
													/>
												) : (
													<div className="w-full h-full flex items-center justify-center bg-muted">
														<IoPerson className="w-20 h-20 text-muted-foreground" />
													</div>
												)}
												<div className="absolute bottom-4 left-4 rounded-full text-sm bg-black/60 text-white px-4 py-2 font-semibold">
													{displayName}
												</div>
											</Card>
										</div>
									</Link>
								</CarouselItem>
							);
						})}
					</CarouselContent>
					<div className="flex items-center justify-center space-x-12 mt-4">
						<CarouselPrevious />
						<CarouselNext />
					</div>
				</Carousel>
			)}

			<Link href={"/artists"} className="mt-10">
				<Button variant={"outline"} className="border-primary">
					Explore All artists
				</Button>
			</Link>
		</div>
	);
}
